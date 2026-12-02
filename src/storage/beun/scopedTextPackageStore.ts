import { Unzip, UnzipPassThrough, zipSync, strToU8 } from 'fflate';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import { sha256BytesHex, sha256Utf8Hex } from '@/storage/beun/beunSecurity';
import { verifyStoredTextSnapshot, type TextDownloadManifestService, type TextManifest, type TextManifestRequest } from '@/features/downloads/data/textDownloadManifest';
import type { AccountScopeManager } from '@/services/auth/accountScope';
import type { BeunSandbox } from '@/storage/filesystem/beunSandbox';
import type { SqliteDriver } from '@/storage/sqlite/driver';

const MAX_ARCHIVE_BYTES = 5 * 1024 * 1024 + 8192;
const MANIFEST_PATH = 'manifest.json';
const SNAPSHOT_PATH = 'content/snapshot.json';
type ScopedRequest = TextManifestRequest & { readonly expectedContentVersion: number };
export interface ScopedTextPackage { readonly localUri: string; readonly archiveSha256: string; readonly sourceSha256: string; readonly verifiedAt: string; readonly contentVersion: number }
interface PackageRow extends Record<string, unknown> { file_name: string; archive_sha256: string; source_sha256: string; archive_bytes: number; content_version: number; verified_at: string }
interface ArchiveManifest { format: 'BEUN_TEXT_ZIP'; version: 1; accountId: string; courseId: string; scopeKind: string; scopeId: string; contentVersion: number; sourceSha256: string; limitations: { quiz: 'not_included'; media: 'not_included'; references: 'text_only_not_fetched' } }
const failure = (causeCode: string) => new AppError({ code: 'VALIDATION', messageKey: 'downloads.invalidTextPackage', safeMessage: 'Çevrimdışı metin paketi doğrulanamadı.', causeCode });
function readZip(bytes: Uint8Array): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = Object.create(null) as Record<string, Uint8Array>;
  const seen = new Set<string>(); let total = 0; let complete = 0;
  const unzip = new Unzip((file) => {
    if (![MANIFEST_PATH, SNAPSHOT_PATH].includes(file.name) || seen.has(file.name) || file.compression !== 0 || file.size === undefined || file.originalSize === undefined || file.size !== file.originalSize || file.originalSize > MAX_ARCHIVE_BYTES) throw failure('TEXT_ARCHIVE_ENTRY');
    seen.add(file.name); const chunks: Uint8Array[] = []; let length = 0;
    file.ondata = (error, chunk, final) => {
      if (error) throw failure('TEXT_ARCHIVE_CORRUPT');
      length += chunk.length; total += chunk.length;
      if (total > MAX_ARCHIVE_BYTES || length > MAX_ARCHIVE_BYTES) throw failure('TEXT_ARCHIVE_SIZE');
      chunks.push(chunk);
      if (final) { const result = new Uint8Array(length); let offset = 0; for (const part of chunks) { result.set(part, offset); offset += part.length; } files[file.name] = result; complete += 1; }
    };
    file.start();
  });
  unzip.register(UnzipPassThrough); unzip.push(bytes, true);
  if (seen.size !== 2 || complete !== 2) throw failure('TEXT_ARCHIVE_ENTRY');
  return files;
}
export class ScopedTextPackageStore {
  private readonly running = new Map<string, { version: number; promise: Promise<Result<ScopedTextPackage>> }>();
  constructor(private readonly options: { readonly accountScope: AccountScopeManager; readonly manifestService: TextDownloadManifestService; readonly sandbox: BeunSandbox; readonly getAccountDb: (accountId: string) => Promise<SqliteDriver | null> }) {}
  private paths(accountId: string, input: ScopedRequest) {
    const key = sha256Utf8Hex(JSON.stringify([accountId, input.courseId, input.scope.kind, input.scope.id]));
    const root = this.options.sandbox.resolveSafeChild(this.options.sandbox.paths.persistentRoot, 'scoped-text');
    return { key, root, resolve: (name: string) => this.options.sandbox.resolveSafeChild(root, name) };
  }
  async install(input: ScopedRequest): Promise<Result<ScopedTextPackage>> {
    const accountId = this.options.accountScope.getAccountId();
    if (!accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'error.authRequired', safeMessage: 'Oturum açmanız gerekiyor.' }));
    const key = JSON.stringify([accountId, input.courseId, input.scope.kind, input.scope.id]);
    const active = this.running.get(key);
    if (active) return active.version === input.expectedContentVersion ? active.promise : err(failure('TEXT_VERSION_CONFLICT'));
    const run = this.installOnce(input, accountId); this.running.set(key, { version: input.expectedContentVersion, promise: run });
    try { return await run; } finally { this.running.delete(key); }
  }
  private async installOnce(input: ScopedRequest, accountId: string): Promise<Result<ScopedTextPackage>> {
    const scope = this.options.accountScope; const { epoch, signal } = scope.captureRequestContext();
    let stage: string | null = null;
    try {
      if (!Number.isSafeInteger(input.expectedContentVersion) || input.expectedContentVersion < 1) throw failure('TEXT_VERSION');
      const source = await this.options.manifestService.fetchVerifiedTextManifest(input);
      if (!source.ok) return source;
      if (scope.isStale(epoch, signal) || scope.getAccountId() !== accountId) throw failure('TEXT_ACCOUNT_CHANGED');
      const db = await this.options.getAccountDb(accountId); if (!db) throw failure('TEXT_ACCOUNT_UNAVAILABLE');
      const manifest: ArchiveManifest = { format: 'BEUN_TEXT_ZIP', version: 1, accountId, courseId: input.courseId, scopeKind: input.scope.kind, scopeId: input.scope.id, contentVersion: source.data.manifest.course.content_version, sourceSha256: source.data.sha256, limitations: source.data.manifest.limitations };
      const archive = zipSync({ [MANIFEST_PATH]: strToU8(JSON.stringify(manifest)), [SNAPSHOT_PATH]: strToU8(source.data.snapshot) }, { level: 0, mtime: new Date('2000-01-01T00:00:00Z') });
      if (archive.length > MAX_ARCHIVE_BYTES) throw failure('TEXT_ARCHIVE_SIZE');
      const archiveSha = sha256BytesHex(archive); const paths = this.paths(accountId, input);
      await this.options.sandbox.fs.ensureDirectory(paths.root);
      const name = `text-${paths.key}-${archiveSha}.beun`; const target = paths.resolve(name);
      if (!(await this.options.sandbox.fs.exists(target))) {
        stage = paths.resolve(`stage-${paths.key}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
        await this.options.sandbox.fs.writeBytes(stage, archive);
        const staged = await this.options.sandbox.fs.readBytes(stage);
        if (staged.length !== archive.length || sha256BytesHex(staged) !== archiveSha) throw failure('TEXT_ARCHIVE_CORRUPT');
        await this.options.sandbox.fs.move(stage, target, { overwrite: false }); stage = null;
      } else {
        const current = await this.options.sandbox.fs.readBytes(target);
        if (current.length !== archive.length || sha256BytesHex(current) !== archiveSha) throw failure('TEXT_ARCHIVE_COLLISION');
      }
      const verifiedAt = new Date().toISOString();
      await db.withTransaction(async (tx) => {
        if (scope.isStale(epoch, signal) || scope.getAccountId() !== accountId) throw failure('TEXT_ACCOUNT_CHANGED');
        const old = await tx.get<PackageRow>('SELECT * FROM scoped_text_packages WHERE account_id = ? AND course_id = ? AND scope_kind = ? AND scope_id = ?', [accountId, input.courseId, input.scope.kind, input.scope.id]);
        if (old && old.content_version > input.expectedContentVersion) throw failure('TEXT_VERSION_DOWNGRADE');
        await tx.run(`INSERT INTO scoped_text_packages (account_id,course_id,scope_kind,scope_id,content_version,file_name,archive_sha256,source_sha256,archive_bytes,verified_at)
          VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_id,course_id,scope_kind,scope_id) DO UPDATE SET content_version=excluded.content_version,file_name=excluded.file_name,archive_sha256=excluded.archive_sha256,source_sha256=excluded.source_sha256,archive_bytes=excluded.archive_bytes,verified_at=excluded.verified_at`, [accountId,input.courseId,input.scope.kind,input.scope.id,input.expectedContentVersion,name,archiveSha,source.data.sha256,archive.length,verifiedAt]);
        if (scope.isStale(epoch, signal) || scope.getAccountId() !== accountId) throw failure('TEXT_ACCOUNT_CHANGED');
      });
      // Immutable historical files are retained until a coordinated, account-scoped
      // collector can prove they are neither indexed nor being installed/read.
      if (scope.isStale(epoch, signal) || scope.getAccountId() !== accountId) throw failure('TEXT_ACCOUNT_CHANGED');
      return ok({ localUri: target, archiveSha256: archiveSha, sourceSha256: source.data.sha256, verifiedAt, contentVersion: input.expectedContentVersion });
    } catch (error) {
      if (stage) await this.options.sandbox.fs.delete(stage).catch(() => undefined);
      return err(error instanceof AppError ? error : failure('TEXT_STORAGE_ERROR'));
    }
  }
  async open(input: ScopedRequest): Promise<Result<TextManifest>> {
    const scope = this.options.accountScope; const accountId = scope.getAccountId(); const { epoch, signal } = scope.captureRequestContext();
    if (!accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'error.authRequired', safeMessage: 'Oturum açmanız gerekiyor.' }));
    try {
      const db = await this.options.getAccountDb(accountId); if (!db) throw failure('TEXT_ACCOUNT_UNAVAILABLE');
      const row = await db.get<PackageRow>('SELECT * FROM scoped_text_packages WHERE account_id = ? AND course_id = ? AND scope_kind = ? AND scope_id = ?', [accountId,input.courseId,input.scope.kind,input.scope.id]);
      const paths = this.paths(accountId, input);
      if (!row || row.content_version !== input.expectedContentVersion || !/^[a-f0-9]{64}$/.test(row.archive_sha256) ||
          !/^[a-f0-9]{64}$/.test(row.source_sha256) || row.file_name !== `text-${paths.key}-${row.archive_sha256}.beun` ||
          !Number.isSafeInteger(row.archive_bytes) || row.archive_bytes <= 0 || row.archive_bytes > MAX_ARCHIVE_BYTES) throw failure('TEXT_INDEX_INVALID');
      const uri = paths.resolve(row.file_name); const info = await this.options.sandbox.fs.getInfo(uri);
      if (!info.exists || info.isDirectory || info.size !== row.archive_bytes) throw failure('TEXT_ARCHIVE_SIZE');
      const bytes = await this.options.sandbox.fs.readBytes(uri);
      if (bytes.length !== row.archive_bytes || sha256BytesHex(bytes) !== row.archive_sha256) throw failure('TEXT_ARCHIVE_CORRUPT');
      const entries = readZip(bytes); const decoder = new TextDecoder('utf-8', { fatal: true });
      const header: unknown = JSON.parse(decoder.decode(entries[MANIFEST_PATH]));
      if (!header || typeof header !== 'object' || Array.isArray(header)) throw failure('TEXT_ARCHIVE_MANIFEST');
      const m = header as ArchiveManifest;
      if (Object.keys(header).sort().join(',') !== ['accountId','contentVersion','courseId','format','limitations','scopeId','scopeKind','sourceSha256','version'].sort().join(',') || m.format !== 'BEUN_TEXT_ZIP' || m.version !== 1 || m.accountId !== accountId || m.courseId !== input.courseId || m.scopeKind !== input.scope.kind || m.scopeId !== input.scope.id || m.contentVersion !== row.content_version || m.sourceSha256 !== row.source_sha256 || !m.limitations || Object.keys(m.limitations).sort().join(',') !== 'media,quiz,references' || m.limitations.quiz !== 'not_included' || m.limitations.media !== 'not_included' || m.limitations.references !== 'text_only_not_fetched') throw failure('TEXT_ARCHIVE_MANIFEST');
      const snapshot = decoder.decode(entries[SNAPSHOT_PATH]);
      const parsed = verifyStoredTextSnapshot(snapshot, row.source_sha256, accountId, input);
      if (!parsed || scope.isStale(epoch, signal) || scope.getAccountId() !== accountId) throw failure('TEXT_ACCOUNT_CHANGED');
      return ok(parsed);
    } catch (error) { return err(error instanceof AppError ? error : failure('TEXT_STORAGE_ERROR')); }
  }
}
