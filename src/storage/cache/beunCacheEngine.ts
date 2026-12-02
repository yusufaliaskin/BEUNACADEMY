import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CacheMetadata,
  CacheReadResult,
  CacheSyncState,
  ClearTemporaryCacheOutcome,
  IsoUtcTimestamp,
  UserId,
} from '@/contracts/models';
import type { CacheEngineFetchInput, CacheEnginePort } from '@/contracts/repositories';
import { sha256Hex } from '@/features/assessment/domain/canonicalHash';
import type { BeunPackageManager } from '@/storage/beun/beunPackageManager';
import type { BeunSandbox } from '@/storage/filesystem/beunSandbox';
import { assertNoForbiddenSecrets } from '@/storage/sqlite/accountDbManager';
import type { SqliteDriver } from '@/storage/sqlite/driver';
import type { SqliteOutboxRepository } from '@/sync/outboxRepository';

export const DEFAULT_CATALOG_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_CURRICULUM_TTL_MS = 10 * 60 * 1000;
export const DEFAULT_PRIVATE_TTL_MS = 60 * 1000;

export const CACHE_TTL_MS = {
  catalog: DEFAULT_CATALOG_TTL_MS,
  curriculum: DEFAULT_CURRICULUM_TTL_MS,
  private: DEFAULT_PRIVATE_TTL_MS,
} as const;

export interface BeunCacheEngineOptions {
  readonly sandbox: BeunSandbox;
  readonly getPublicDb: () => Promise<SqliteDriver | null>;
  readonly getAccountDb: (accountId: UserId) => Promise<SqliteDriver | null>;
  readonly getOutbox?: (accountId: UserId) => Promise<SqliteOutboxRepository | null>;
  readonly packageManager?: BeunPackageManager | null;
  readonly maxMemoryEntries?: number;
  readonly now?: () => Date;
  readonly random?: () => number;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

interface L1Entry<T = unknown> {
  readonly data: T;
  readonly metadata: CacheMetadata;
}

interface CacheEntryRow extends Record<string, unknown> {
  cache_key: string;
  user_scope: string;
  entity_id: string;
  content_version: number;
  payload_json: string;
  updated_at: string;
  expires_at: string;
  last_accessed_at: string;
  byte_size: number;
  sync_state: CacheSyncState;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function makeAbortedError(): AppError {
  return new AppError({
    code: 'NETWORK',
    messageKey: 'error.aborted',
    safeMessage: 'İstek iptal edildi.',
    retryable: false,
    causeCode: 'ABORT_ERR',
  });
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function computeRetryBackoffMs(attempt: number, randomValue: number): number {
  const base = Math.min(8_000, 120 * Math.pow(2, Math.max(0, attempt)));
  const jitter = Math.round(base * 0.25 * Math.min(1, Math.max(0, randomValue)));
  return base + jitter;
}

function extractUserIdFromScope(userScope: string): UserId | null {
  if (userScope === 'public' || userScope === 'anonymous') {
    return null;
  }
  if (userScope.startsWith('user:')) {
    const id = userScope.slice('user:'.length).trim();
    return id || null;
  }
  return userScope.trim() || null;
}

function sanitizeMediaExt(keyOrUrl: string): string {
  const clean = keyOrUrl.split('?')[0]?.split('#')[0] ?? '';
  const lastDot = clean.lastIndexOf('.');
  if (lastDot === -1) return '.bin';
  const ext = clean.slice(lastDot).toLowerCase().replace(/[^a-z0-9.]/g, '');
  if (
    !ext ||
    ext.length > 8 ||
    ext === '.js' ||
    ext === '.mjs' ||
    ext === '.cjs' ||
    ext === '.sh' ||
    ext === '.exe' ||
    ext === '.html'
  ) {
    return '.bin';
  }
  return ext;
}

/**
 * 4-Layer Cache Engine (Section 12):
 * - L1: Bounded in-memory LRU cache isolated by `userScope`
 * - L2: Persistent SQLite `cache_entries` table (`beun_public.db` / per-account DB)
 * - L3: Temporary FileSystem image/media cache (`Beun/cache/images/`, `Beun/cache/media/`)
 * - L4: Verified `.beun` offline course packages via `BeunPackageManager`
 *
 * Supports `stale-while-revalidate`, `network-first`, and `cache-first` strategies,
 * request deduplication, `AbortSignal` cancellation, and exponential backoff + jitter.
 * Never fabricates fake/mock data on server failure.
 */
export class BeunCacheEngine implements CacheEnginePort {
  private readonly sandbox: BeunSandbox;
  private readonly getPublicDb: () => Promise<SqliteDriver | null>;
  private readonly getAccountDb: (accountId: UserId) => Promise<SqliteDriver | null>;
  private readonly getOutbox?: (accountId: UserId) => Promise<SqliteOutboxRepository | null>;
  private readonly packageManager: BeunPackageManager | null;
  private readonly maxMemoryEntries: number;
  private readonly now: () => Date;
  private readonly random: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;

  private readonly l1 = new Map<string, L1Entry>();
  private readonly inFlight = new Map<string, Promise<Result<CacheReadResult<unknown>>>>();

  constructor(options: BeunCacheEngineOptions) {
    this.sandbox = options.sandbox;
    this.getPublicDb = options.getPublicDb;
    this.getAccountDb = options.getAccountDb;
    this.getOutbox = options.getOutbox;
    this.packageManager = options.packageManager ?? null;
    this.maxMemoryEntries = Math.max(16, options.maxMemoryEntries ?? 250);
    this.now = options.now ?? (() => new Date());
    this.random = options.random ?? Math.random;
    this.sleep = options.sleep ?? defaultSleep;
  }

  private compositeKey(userScope: string, cacheKey: string): string {
    return `${userScope}::${cacheKey}`;
  }

  private async resolveDb(userScope: string): Promise<SqliteDriver | null> {
    if (userScope === 'public' || userScope === 'anonymous') {
      return this.getPublicDb();
    }
    const accountId = extractUserIdFromScope(userScope);
    if (!accountId) return null;
    return this.getAccountDb(accountId);
  }

  private isExpired(expiresAt: IsoUtcTimestamp, nowMs: number): boolean {
    const exp = Date.parse(expiresAt);
    return Number.isNaN(exp) || exp <= nowMs;
  }

  private writeL1<T>(data: T, metadata: CacheMetadata): void {
    const key = this.compositeKey(metadata.userScope, metadata.cacheKey);
    if (this.l1.has(key)) {
      this.l1.delete(key);
    }
    this.l1.set(key, { data, metadata });
    while (this.l1.size > this.maxMemoryEntries) {
      const oldestKey = this.l1.keys().next().value;
      if (oldestKey === undefined) break;
      this.l1.delete(oldestKey);
    }
  }

  private readL1<T>(
    userScope: string,
    cacheKey: string,
  ): { readonly data: T; readonly metadata: CacheMetadata; readonly stale: boolean } | null {
    const key = this.compositeKey(userScope, cacheKey);
    const entry = this.l1.get(key);
    if (!entry) return null;

    const nowDate = this.now();
    const stale = this.isExpired(entry.metadata.expiresAt, nowDate.getTime());
    const updatedMeta: CacheMetadata = {
      ...entry.metadata,
      lastAccessedAt: nowDate.toISOString(),
      syncState: stale ? 'stale' : entry.metadata.syncState,
      layer: 'L1',
    };
    this.l1.delete(key);
    this.l1.set(key, { data: entry.data, metadata: updatedMeta });
    return { data: entry.data as T, metadata: updatedMeta, stale };
  }

  private async readL2<T>(
    userScope: string,
    cacheKey: string,
  ): Promise<{ readonly data: T; readonly metadata: CacheMetadata; readonly stale: boolean } | null> {
    const db = await this.resolveDb(userScope);
    if (!db) return null;
    try {
      const row = await db.get<CacheEntryRow>(
        `SELECT cache_key, user_scope, entity_id, content_version, payload_json,
                updated_at, expires_at, last_accessed_at, byte_size, sync_state
         FROM cache_entries
         WHERE cache_key = ? AND user_scope = ?`,
        [cacheKey, userScope],
      );
      if (!row) return null;

      const nowDate = this.now();
      const nowIso = nowDate.toISOString();
      await db.run(
        'UPDATE cache_entries SET last_accessed_at = ? WHERE cache_key = ? AND user_scope = ?',
        [nowIso, cacheKey, userScope],
      );
      const stale = this.isExpired(row.expires_at, nowDate.getTime());
      const metadata: CacheMetadata = {
        cacheKey: row.cache_key,
        userScope: row.user_scope,
        entityId: row.entity_id,
        contentVersion: row.content_version,
        updatedAt: row.updated_at,
        expiresAt: row.expires_at,
        lastAccessedAt: nowIso,
        byteSize: row.byte_size,
        syncState: stale ? 'stale' : row.sync_state,
        layer: 'L2',
      };
      const parsed = JSON.parse(row.payload_json) as T;
      this.writeL1(parsed, { ...metadata, layer: 'L1' });
      return { data: parsed, metadata, stale };
    } catch {
      return null;
    }
  }

  async getCached<T>(
    userScope: string,
    cacheKey: string,
  ): Promise<{ readonly data: T; readonly metadata: CacheMetadata } | null> {
    const fromL1 = this.readL1<T>(userScope, cacheKey);
    if (fromL1) {
      return { data: fromL1.data, metadata: fromL1.metadata };
    }
    const fromL2 = await this.readL2<T>(userScope, cacheKey);
    if (fromL2) {
      return { data: fromL2.data, metadata: fromL2.metadata };
    }
    return null;
  }

  async setCached<T>(input: {
    readonly cacheKey: string;
    readonly userScope: string;
    readonly entityId: string;
    readonly data: T;
    readonly ttlMs: number;
    readonly contentVersion?: number;
    readonly syncState?: CacheSyncState;
  }): Promise<CacheMetadata> {
    assertNoForbiddenSecrets(input.data);
    const nowDate = this.now();
    const nowIso = nowDate.toISOString();
    const expiresAt = new Date(nowDate.getTime() + Math.max(0, input.ttlMs)).toISOString();
    const serialized = JSON.stringify(input.data);
    const byteSize = utf8ByteLength(serialized);
    const metadata: CacheMetadata = {
      cacheKey: input.cacheKey,
      userScope: input.userScope,
      entityId: input.entityId,
      contentVersion: input.contentVersion ?? 1,
      updatedAt: nowIso,
      expiresAt,
      lastAccessedAt: nowIso,
      byteSize,
      syncState: input.syncState ?? 'fresh',
      layer: 'L1',
    };

    this.writeL1(input.data, metadata);

    const db = await this.resolveDb(input.userScope);
    if (db) {
      try {
        await db.run(
          `INSERT INTO cache_entries (
             cache_key, user_scope, entity_id, content_version, payload_json,
             updated_at, expires_at, last_accessed_at, byte_size, sync_state
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(cache_key, user_scope) DO UPDATE SET
             entity_id = excluded.entity_id,
             content_version = excluded.content_version,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at,
             expires_at = excluded.expires_at,
             last_accessed_at = excluded.last_accessed_at,
             byte_size = excluded.byte_size,
             sync_state = excluded.sync_state`,
          [
            metadata.cacheKey,
            metadata.userScope,
            metadata.entityId,
            metadata.contentVersion,
            serialized,
            metadata.updatedAt,
            metadata.expiresAt,
            metadata.lastAccessedAt,
            metadata.byteSize,
            metadata.syncState,
          ],
        );
      } catch {
        // Best-effort L2 persistence
      }
    }

    return metadata;
  }

  private async runFetcherWithRetry<T>(
    fetcher: (signal: AbortSignal) => Promise<Result<T>>,
    signal: AbortSignal,
    maxRetries: number,
  ): Promise<Result<T>> {
    let lastErr: AppError | null = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (signal.aborted) {
        return err(makeAbortedError());
      }
      const res = await fetcher(signal);
      if (res.ok) {
        return res;
      }
      lastErr = res.error;
      const retryable =
        res.error.retryable &&
        res.error.causeCode !== 'ABORT_ERR' &&
        (res.error.code === 'NETWORK' || res.error.code === 'RATE_LIMIT');
      if (!retryable || attempt >= maxRetries) {
        return res;
      }
      const delayMs = computeRetryBackoffMs(attempt, this.random());
      try {
        await this.sleep(delayMs, signal);
      } catch {
        return err(makeAbortedError());
      }
    }
    return err(
      lastErr ??
        new AppError({
          code: 'NETWORK',
          messageKey: 'error.network',
          safeMessage: 'Ağ isteği başarısız oldu.',
          retryable: true,
        }),
    );
  }

  async fetch<T>(input: CacheEngineFetchInput<T>): Promise<Result<CacheReadResult<T>>> {
    if (input.signal?.aborted) {
      return err(makeAbortedError());
    }

    const dedupKey = this.compositeKey(input.userScope, input.cacheKey);

    if (input.strategy === 'cache-first' || input.strategy === 'stale-while-revalidate') {
      const fromL1 = this.readL1<T>(input.userScope, input.cacheKey);
      const cached = fromL1 ?? (await this.readL2<T>(input.userScope, input.cacheKey));
      if (cached) {
        if (!cached.stale || input.strategy === 'cache-first') {
          return ok({
            data: cached.data,
            source: cached.metadata.layer,
            metadata: cached.metadata,
            stale: cached.stale,
            revalidating: false,
          });
        }
        void this.fetchDedup(dedupKey, input);
        return ok({
          data: cached.data,
          source: cached.metadata.layer,
          metadata: cached.metadata,
          stale: true,
          revalidating: true,
        });
      }
    }

    return this.fetchDedup(dedupKey, input);
  }

  private async fetchDedup<T>(
    dedupKey: string,
    input: CacheEngineFetchInput<T>,
  ): Promise<Result<CacheReadResult<T>>> {
    const existing = this.inFlight.get(dedupKey);
    if (existing) {
      return existing as Promise<Result<CacheReadResult<T>>>;
    }

    const controller = new AbortController();
    const externalSignal = input.signal;
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    const promise = (async (): Promise<Result<CacheReadResult<T>>> => {
      try {
        const fetched = await this.runFetcherWithRetry(
          input.fetcher,
          controller.signal,
          input.maxRetries ?? 0,
        );

        if (controller.signal.aborted) {
          return err(makeAbortedError());
        }

        if (fetched.ok) {
          const metadata = await this.setCached({
            cacheKey: input.cacheKey,
            userScope: input.userScope,
            entityId: input.entityId,
            data: fetched.data,
            ttlMs: input.ttlMs,
            contentVersion: input.contentVersion,
            syncState: 'fresh',
          });
          return ok({
            data: fetched.data,
            source: 'network',
            metadata,
            stale: false,
            revalidating: false,
          });
        }

        if (fetched.error.code === 'NETWORK') {
          if (input.readOfflineFallback) {
            const l4 = await input.readOfflineFallback();
            if (l4 && l4.ok) {
              const nowIso = this.now().toISOString();
              const metadata: CacheMetadata = {
                cacheKey: input.cacheKey,
                userScope: input.userScope,
                entityId: input.entityId,
                contentVersion: input.contentVersion ?? 1,
                updatedAt: nowIso,
                expiresAt: new Date(this.now().getTime() + input.ttlMs).toISOString(),
                lastAccessedAt: nowIso,
                byteSize: utf8ByteLength(JSON.stringify(l4.data)),
                syncState: 'offline',
                layer: 'L4',
              };
              return ok({
                data: l4.data,
                source: 'L4',
                metadata,
                stale: false,
                revalidating: false,
              });
            }
          }

          const fallbackL2 = await this.readL2<T>(input.userScope, input.cacheKey);
          if (fallbackL2) {
            return ok({
              data: fallbackL2.data,
              source: 'L2',
              metadata: { ...fallbackL2.metadata, syncState: 'offline' },
              stale: true,
              revalidating: false,
            });
          }
        }

        return fetched;
      } finally {
        externalSignal?.removeEventListener('abort', onExternalAbort);
        this.inFlight.delete(dedupKey);
      }
    })();

    this.inFlight.set(dedupKey, promise as Promise<Result<CacheReadResult<unknown>>>);
    return promise;
  }

  async putL3Asset(
    kind: 'images' | 'media',
    assetKey: string,
    bytes: Uint8Array,
  ): Promise<string> {
    await this.sandbox.ensureLayout();
    const dir = kind === 'images' ? this.sandbox.paths.imageCacheDir : this.sandbox.paths.mediaCacheDir;
    const fileName = `${sha256Hex(assetKey)}${sanitizeMediaExt(assetKey)}`;
    const targetUri = this.sandbox.resolveSafeChild(dir, fileName);
    await this.sandbox.fs.writeBytes(targetUri, bytes);
    return targetUri;
  }

  async getL3Asset(
    kind: 'images' | 'media',
    assetKey: string,
  ): Promise<{ readonly uri: string; readonly bytes: Uint8Array } | null> {
    await this.sandbox.ensureLayout();
    const dir = kind === 'images' ? this.sandbox.paths.imageCacheDir : this.sandbox.paths.mediaCacheDir;
    const fileName = `${sha256Hex(assetKey)}${sanitizeMediaExt(assetKey)}`;
    const targetUri = this.sandbox.resolveSafeChild(dir, fileName);
    const info = await this.sandbox.fs.getInfo(targetUri);
    if (!info.exists || info.isDirectory) {
      return null;
    }
    const bytes = await this.sandbox.fs.readBytes(targetUri);
    return { uri: targetUri, bytes };
  }

  async clearUserScope(userScope: string): Promise<number> {
    const prefix = `${userScope}::`;
    let removed = 0;
    for (const key of Array.from(this.l1.keys())) {
      if (key.startsWith(prefix)) {
        this.l1.delete(key);
        removed += 1;
      }
    }
    const rawId = extractUserIdFromScope(userScope);
    if (rawId) {
      const altPrefix = userScope.startsWith('user:') ? `${rawId}::` : `user:${rawId}::`;
      for (const key of Array.from(this.l1.keys())) {
        if (key.startsWith(altPrefix)) {
          this.l1.delete(key);
          removed += 1;
        }
      }
    }
    return removed;
  }

  /**
   * Section 12 safe temporary cache cleanup:
   * - Clears ONLY L1 in-memory temporary queries and L3 (`Beun/cache/images`, `Beun/cache/media`)
   *   plus abandoned download temp files.
   * - NEVER touches installed L4 `.beun` packages, unsynced notes, quiz drafts, or pending outbox!
   */
  async clearTemporaryCache(accountId?: UserId | null): Promise<ClearTemporaryCacheOutcome> {
    await this.sandbox.ensureLayout();

    const clearedL1Entries = this.l1.size;
    this.l1.clear();

    const imagesCleared = await this.sandbox.clearDirectoryContents(this.sandbox.paths.imageCacheDir);
    const mediaCleared = await this.sandbox.clearDirectoryContents(this.sandbox.paths.mediaCacheDir);

    const activeStagingPaths = new Set<string>();
    if (accountId) {
      const db = await this.getAccountDb(accountId);
      if (db) {
        const rows = await db.all<{ staging_path: string | null }>(
          `SELECT staging_path FROM download_tasks
           WHERE account_id = ? AND state IN ('QUEUED', 'DOWNLOADING', 'PAUSED', 'VERIFYING', 'INSTALLING')`,
          [accountId],
        );
        for (const r of rows) {
          if (r.staging_path) activeStagingPaths.add(r.staging_path);
        }
      }
    }

    let clearedDownloadTempFiles = 0;
    let clearedDownloadTempBytes = 0;
    const dlEntries = await this.sandbox.fs.listDirectory(this.sandbox.paths.downloadsDir);
    for (const entry of dlEntries) {
      if (entry.name === '.nobackup') continue;
      if (activeStagingPaths.has(entry.uri)) continue;
      if (!entry.isDirectory) {
        clearedDownloadTempBytes += entry.size;
        clearedDownloadTempFiles += 1;
      }
      await this.sandbox.fs.delete(entry.uri);
    }

    let preservedPackagesCount = 0;
    let preservedPendingOutboxCount = 0;
    if (accountId) {
      if (this.packageManager) {
        const pkgs = await this.packageManager.listInstalledPackages(accountId);
        preservedPackagesCount = pkgs.length;
      }
      if (this.getOutbox) {
        const outbox = await this.getOutbox(accountId);
        if (outbox) {
          const snap = await outbox.getStatusSnapshot(accountId);
          if (snap.ok) {
            preservedPendingOutboxCount = snap.data.pendingCount + snap.data.inFlightCount;
          }
        }
      }
    }

    return {
      clearedL1Entries,
      clearedL3Files: imagesCleared.removedFiles + mediaCleared.removedFiles,
      clearedDownloadTempFiles,
      freedBytes: imagesCleared.removedBytes + mediaCleared.removedBytes + clearedDownloadTempBytes,
      preservedPackagesCount,
      preservedPendingOutboxCount,
    };
  }
}
