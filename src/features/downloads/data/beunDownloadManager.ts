import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CourseDetail,
  CourseId,
  DownloadPreferences,
  DownloadReconciliationReport,
  DownloadState,
  DownloadTaskRecord,
  IsoUtcTimestamp,
  LessonDetail,
  UserId,
} from '@/contracts/models';
import type { DownloadManagerPort } from '@/contracts/repositories';
import type { BeunPackageManager } from '@/storage/beun/beunPackageManager';
import type { BuildBeunAssetInput as BeunBuildAssetInput } from '@/storage/beun/beunPackageCodec';
import { buildBeunPackageFileName, sanitizeSlugSegment } from '@/storage/beun/beunSecurity';
import type { BeunSandbox } from '@/storage/filesystem/beunSandbox';
import { sanitizeAccountId } from '@/storage/sqlite/accountDbManager';
import type { SqliteDriver } from '@/storage/sqlite/driver';
import { assertValidDownloadTransition } from '@/features/downloads/domain/downloadStateMachine';

export type NetworkConnectionType = 'wifi' | 'cellular' | 'ethernet' | 'none' | 'unknown';
export type DownloadNetworkType = NetworkConnectionType;

export interface DownloadHttpRequest {
  readonly url: string;
  readonly rangeHeader?: string;
  readonly ifMatch?: string;
  readonly signal: AbortSignal;
  readonly onChunk?: (chunk: Uint8Array, totalBytes: number | null) => Promise<void> | void;
}

export interface DownloadHttpResponse {
  readonly status: number;
  readonly etag: string | null;
  readonly contentVersion: number | null;
  readonly totalBytes: number | null;
  readonly body: Uint8Array;
  readonly abortedByPause?: boolean;
}

export type DownloadHttpClient = (req: DownloadHttpRequest) => Promise<DownloadHttpResponse>;

export interface StartUrlDownloadInput {
  readonly accountId: UserId;
  readonly courseId: CourseId;
  readonly packageId: string;
  readonly contentVersion: number;
  readonly sourceUrl: string;
  readonly expectedBytes?: number | null;
  readonly wifiOnly?: boolean;
  readonly entitlementCheck?: (accountId: UserId, courseId: CourseId) => Promise<Result<boolean>>;
}

export interface StartCoursePackageDownloadInput {
  readonly accountId: UserId;
  readonly courseDetail: CourseDetail;
  readonly lessons: readonly LessonDetail[];
  readonly assets?: readonly BeunBuildAssetInput[];
  readonly packageId?: string;
  readonly wifiOnly?: boolean;
  readonly entitlementCheck?: (accountId: UserId, courseId: CourseId) => Promise<Result<boolean>>;
}

export interface BeunDownloadManagerOptions {
  readonly sandbox: BeunSandbox;
  readonly packageManager: BeunPackageManager;
  readonly getAccountDb: (accountId: UserId) => Promise<SqliteDriver | null>;
  readonly httpClient?: DownloadHttpClient;
  readonly getNetworkType?: () => NetworkConnectionType;
  readonly initialPreferences?: Partial<DownloadPreferences>;
  readonly now?: () => IsoUtcTimestamp;
}

interface DownloadTaskRow extends Record<string, unknown> {
  account_id: string;
  course_id: string;
  package_id: string;
  content_version: number;
  state: DownloadState;
  bytes_downloaded: number;
  total_bytes: number | null;
  etag: string | null;
  source_url: string | null;
  staging_path: string | null;
  target_file_name: string | null;
  wifi_only: number;
  error_code: DownloadTaskRecord['errorCode'];
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

const DEFAULT_MIN_FREE_BUFFER_BYTES = 10 * 1024 * 1024; // 10 MB safety buffer

function mapTaskRow(row: DownloadTaskRow): DownloadTaskRecord {
  const progressRatio =
    row.state === 'READY'
      ? 1
      : row.total_bytes && row.total_bytes > 0
        ? Math.min(1, Math.max(0, row.bytes_downloaded / row.total_bytes))
        : 0;
  return {
    courseId: row.course_id,
    accountId: row.account_id,
    packageId: row.package_id,
    contentVersion: row.content_version,
    state: row.state,
    bytesDownloaded: row.bytes_downloaded,
    totalBytes: row.total_bytes,
    progressRatio,
    etag: row.etag,
    sourceUrl: row.source_url,
    stagingPath: row.staging_path,
    targetFileName: row.target_file_name,
    wifiOnly: row.wifi_only === 1,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function defaultFetchHttpClient(req: DownloadHttpRequest): Promise<DownloadHttpResponse> {
  const headers: Record<string, string> = {};
  if (req.rangeHeader) headers.Range = req.rangeHeader;
  if (req.ifMatch) headers['If-Match'] = req.ifMatch;

  const response = await fetch(req.url, {
    method: 'GET',
    headers,
    signal: req.signal,
  });

  const etag = response.headers.get('etag');
  const cvHeader = response.headers.get('x-content-version');
  const contentVersion = cvHeader ? Number.parseInt(cvHeader, 10) : null;
  const contentLengthHeader = response.headers.get('content-length');
  const totalBytes = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : null;

  if (!response.ok && response.status !== 206 && response.status !== 412) {
    throw new AppError({
      code: response.status === 403 ? 'FORBIDDEN' : response.status === 404 ? 'NOT_FOUND' : 'NETWORK',
      messageKey: 'downloads.httpError',
      safeMessage: `Paket indirme isteği başarısız oldu (HTTP ${response.status}).`,
      retryable: response.status >= 500 || response.status === 429,
      causeCode: `HTTP_${response.status}`,
    });
  }

  const arrayBuffer = await response.arrayBuffer();
  const body = new Uint8Array(arrayBuffer);
  if (req.onChunk && body.byteLength > 0) {
    await req.onChunk(body, totalBytes);
  }

  return {
    status: response.status,
    etag,
    contentVersion: Number.isFinite(contentVersion) ? contentVersion : null,
    totalBytes: Number.isFinite(totalBytes) ? totalBytes : body.byteLength,
    body,
  };
}

/**
 * 11-State Download Manager & Reconciliation Engine (Section 14).
 * Enforces strict FSM transitions, pre-download disk space checks, Wi-Fi-only guard,
 * HTTP Range resumability with ETag/contentVersion change reset, atomic `.beun` verification &
 * installation, startup crash reconciliation, and local-only deletion.
 */
export class BeunDownloadManager implements DownloadManagerPort {
  private readonly sandbox: BeunSandbox;
  private readonly packageManager: BeunPackageManager;
  private readonly getAccountDb: (accountId: UserId) => Promise<SqliteDriver | null>;
  private readonly httpClient: DownloadHttpClient;
  private readonly getNetworkType: () => NetworkConnectionType;
  private networkType: NetworkConnectionType = 'unknown';
  private readonly now: () => IsoUtcTimestamp;

  private preferences: DownloadPreferences;
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly pausedSignals = new Set<string>();
  private readonly listeners = new Set<(task: DownloadTaskRecord) => void>();

  constructor(options: BeunDownloadManagerOptions) {
    this.sandbox = options.sandbox;
    this.packageManager = options.packageManager;
    this.getAccountDb = options.getAccountDb;
    this.httpClient = options.httpClient ?? defaultFetchHttpClient;
    this.getNetworkType = options.getNetworkType ?? (() => this.networkType);
    this.now = options.now ?? (() => new Date().toISOString());
    this.preferences = {
      wifiOnly: options.initialPreferences?.wifiOnly ?? false,
      minFreeSpaceBufferBytes:
        options.initialPreferences?.minFreeSpaceBufferBytes ?? DEFAULT_MIN_FREE_BUFFER_BYTES,
    };
  }

  private taskKey(accountId: UserId, courseId: CourseId): string {
    return `${accountId}::${courseId}`;
  }

  private emit(task: DownloadTaskRecord): void {
    for (const listener of this.listeners) {
      try {
        listener(task);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  subscribe(listener: (task: DownloadTaskRecord) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getPreferences(): DownloadPreferences {
    return { ...this.preferences };
  }

  setNetworkType(type: NetworkConnectionType): void {
    this.networkType = type;
  }

  setPreferences(update: Partial<DownloadPreferences>): DownloadPreferences {
    this.preferences = {
      wifiOnly: update.wifiOnly ?? this.preferences.wifiOnly,
      minFreeSpaceBufferBytes:
        update.minFreeSpaceBufferBytes ?? this.preferences.minFreeSpaceBufferBytes,
    };
    return this.getPreferences();
  }

  private async requireDb(accountId: UserId): Promise<Result<SqliteDriver>> {
    const db = await this.getAccountDb(accountId);
    if (!db) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'storage.accountDbUnavailable',
          safeMessage: 'Aktif kullanıcı veritabanı bulunamadı.',
          retryable: false,
          causeCode: 'ACCOUNT_DB_UNAVAILABLE',
        }),
      );
    }
    return ok(db);
  }

  async getTask(accountId: UserId, courseId: CourseId): Promise<DownloadTaskRecord | null> {
    const db = await this.getAccountDb(accountId);
    if (!db) return null;
    const row = await db.get<DownloadTaskRow>(
      'SELECT * FROM download_tasks WHERE account_id = ? AND course_id = ?',
      [accountId, courseId],
    );
    return row ? mapTaskRow(row) : null;
  }

  async listTasks(accountId: UserId): Promise<readonly DownloadTaskRecord[]> {
    const db = await this.getAccountDb(accountId);
    if (!db) return [];
    const rows = await db.all<DownloadTaskRow>(
      'SELECT * FROM download_tasks WHERE account_id = ? ORDER BY updated_at DESC',
      [accountId],
    );
    return rows.map(mapTaskRow);
  }

  async getState(accountId: UserId, courseId: CourseId): Promise<DownloadState> {
    const task = await this.getTask(accountId, courseId);
    return task ? task.state : 'NOT_DOWNLOADED';
  }

  private async saveTask(db: SqliteDriver, task: DownloadTaskRecord): Promise<DownloadTaskRecord> {
    await db.run(
      `INSERT INTO download_tasks (
         account_id, course_id, package_id, content_version, state, bytes_downloaded,
         total_bytes, etag, source_url, staging_path, target_file_name, wifi_only,
         error_code, error_message, created_at, updated_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id, course_id) DO UPDATE SET
         package_id = excluded.package_id,
         content_version = excluded.content_version,
         state = excluded.state,
         bytes_downloaded = excluded.bytes_downloaded,
         total_bytes = excluded.total_bytes,
         etag = excluded.etag,
         source_url = excluded.source_url,
         staging_path = excluded.staging_path,
         target_file_name = excluded.target_file_name,
         wifi_only = excluded.wifi_only,
         error_code = excluded.error_code,
         error_message = excluded.error_message,
         updated_at = excluded.updated_at`,
      [
        task.accountId,
        task.courseId,
        task.packageId,
        task.contentVersion,
        task.state,
        task.bytesDownloaded,
        task.totalBytes,
        task.etag,
        task.sourceUrl,
        task.stagingPath,
        task.targetFileName,
        task.wifiOnly ? 1 : 0,
        task.errorCode,
        task.errorMessage,
        task.createdAt,
        task.updatedAt,
      ],
    );
    this.emit(task);
    return task;
  }

  private async transitionTask(
    db: SqliteDriver,
    current: DownloadTaskRecord,
    nextState: DownloadState,
    patch: Partial<DownloadTaskRecord> = {},
  ): Promise<DownloadTaskRecord> {
    assertValidDownloadTransition(current.state, nextState);
    const updated: DownloadTaskRecord = {
      ...current,
      ...patch,
      state: nextState,
      updatedAt: this.now(),
    };
    const progressRatio =
      updated.state === 'READY'
        ? 1
        : updated.totalBytes && updated.totalBytes > 0
          ? Math.min(1, Math.max(0, updated.bytesDownloaded / updated.totalBytes))
          : updated.progressRatio;
    return this.saveTask(db, { ...updated, progressRatio });
  }

  private async assertPreflightGuards(
    expectedBytes: number | null | undefined,
    wifiOnlyOverride?: boolean,
  ): Promise<Result<void>> {
    const wifiOnly = wifiOnlyOverride ?? this.preferences.wifiOnly;
    const netType = this.getNetworkType();
    if (netType === 'none') {
      return err(
        new AppError({
          code: 'NETWORK',
          messageKey: 'downloads.offline',
          safeMessage: 'İndirme başlatmak için internet bağlantısı gerekiyor.',
          retryable: true,
          causeCode: 'NETWORK_OFFLINE',
        }),
      );
    }
    if (wifiOnly && netType !== 'wifi') {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'downloads.wifiRequired',
          safeMessage: 'Yalnızca Wi-Fi üzerinden indirme tercihi etkin.',
          retryable: true,
          causeCode: 'WIFI_REQUIRED',
        }),
      );
    }

    const availableBytes = await this.sandbox.fs.getAvailableDiskBytes();
    const neededBytes = Math.max(0, expectedBytes ?? 0) + this.preferences.minFreeSpaceBufferBytes;
    if (availableBytes !== null && availableBytes < neededBytes) {
      return err(
        new AppError({
          code: 'UNKNOWN',
          messageKey: 'downloads.insufficientSpace',
          safeMessage: 'Cihazda yeterli boş depolama alanı bulunmuyor.',
          retryable: false,
          causeCode: 'STORAGE_INSUFFICIENT_SPACE',
          details: { availableBytes, requiredBytes: neededBytes },
        }),
      );
    }

    return ok(undefined);
  }

  /**
   * Downloads a `.beun` package from a remote URL with HTTP Range resumability,
   * ETag/contentVersion validation, SHA-256 verification, and atomic installation.
   */
  async startUrlDownload(input: StartUrlDownloadInput): Promise<Result<DownloadTaskRecord>> {
    await this.sandbox.ensureLayout();

    const preflight = await this.assertPreflightGuards(input.expectedBytes, input.wifiOnly);
    if (!preflight.ok) return preflight;

    if (input.entitlementCheck) {
      const entRes = await input.entitlementCheck(input.accountId, input.courseId);
      if (!entRes.ok) return entRes;
      if (!entRes.data) {
        return err(
          new AppError({
            code: 'FORBIDDEN',
            messageKey: 'downloads.notEntitled',
            safeMessage: 'Bu kursu indirmek için kayıtlı olmanız gerekiyor.',
            retryable: false,
            causeCode: 'BEUN_NOT_ENTITLED',
          }),
        );
      }
    }

    const dbRes = await this.requireDb(input.accountId);
    if (!dbRes.ok) return dbRes;
    const db = dbRes.data;

    const existing = await this.getTask(input.accountId, input.courseId);
    const nowIso = this.now();
    const safeAcc = sanitizeAccountId(input.accountId);
    const partPath = this.sandbox.resolveSafeChild(
      this.sandbox.paths.downloadsDir,
      `${safeAcc}__${sanitizeSlugSegment(input.courseId)}.part`,
    );
    const targetFileName = buildBeunPackageFileName(
      input.courseId,
      input.contentVersion,
      input.packageId,
    );

    const baseTask: DownloadTaskRecord = existing ?? {
      courseId: input.courseId,
      accountId: input.accountId,
      packageId: input.packageId,
      contentVersion: input.contentVersion,
      state: 'NOT_DOWNLOADED',
      bytesDownloaded: 0,
      totalBytes: input.expectedBytes ?? null,
      progressRatio: 0,
      etag: null,
      sourceUrl: input.sourceUrl,
      stagingPath: partPath,
      targetFileName,
      wifiOnly: input.wifiOnly ?? this.preferences.wifiOnly,
      errorCode: null,
      errorMessage: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // If starting fresh over READY, move to UPDATE_AVAILABLE first if version changed, else reset safely
    let queuedTask: DownloadTaskRecord;
    if (baseTask.state === 'READY') {
      const updateTask = await this.transitionTask(db, baseTask, 'UPDATE_AVAILABLE');
      queuedTask = await this.transitionTask(db, updateTask, 'QUEUED', {
        packageId: input.packageId,
        contentVersion: input.contentVersion,
        sourceUrl: input.sourceUrl,
        stagingPath: partPath,
        targetFileName,
        totalBytes: input.expectedBytes ?? null,
        bytesDownloaded: 0,
        etag: null,
        errorCode: null,
        errorMessage: null,
      });
    } else if (baseTask.state === 'QUEUED') {
      queuedTask = baseTask;
    } else {
      queuedTask = await this.transitionTask(db, baseTask, 'QUEUED', {
        packageId: input.packageId,
        contentVersion: input.contentVersion,
        sourceUrl: input.sourceUrl,
        stagingPath: partPath,
        targetFileName,
        totalBytes: input.expectedBytes ?? baseTask.totalBytes,
        errorCode: null,
        errorMessage: null,
      });
    }

    return this.executeTransfer(db, queuedTask, input.entitlementCheck);
  }

  /**
   * Builds and installs a verified `.beun` package directly from authorized Supabase
   * course/lesson/asset data through the full 11-state lifecycle.
   */
  async startCoursePackageDownload(
    input: StartCoursePackageDownloadInput,
  ): Promise<Result<DownloadTaskRecord>> {
    await this.sandbox.ensureLayout();
    const preflight = await this.assertPreflightGuards(256 * 1024, input.wifiOnly);
    if (!preflight.ok) return preflight;

    const dbRes = await this.requireDb(input.accountId);
    if (!dbRes.ok) return dbRes;
    const db = dbRes.data;

    const courseId = input.courseDetail.course.id;
    const contentVersion = input.courseDetail.course.contentVersion;
    const packageId = input.packageId ?? `pkg-${sanitizeSlugSegment(courseId)}-v${contentVersion}`;
    const existing = await this.getTask(input.accountId, courseId);
    const nowIso = this.now();

    let task: DownloadTaskRecord = existing ?? {
      courseId,
      accountId: input.accountId,
      packageId,
      contentVersion,
      state: 'NOT_DOWNLOADED',
      bytesDownloaded: 0,
      totalBytes: null,
      progressRatio: 0,
      etag: null,
      sourceUrl: null,
      stagingPath: null,
      targetFileName: buildBeunPackageFileName(courseId, contentVersion, packageId),
      wifiOnly: input.wifiOnly ?? this.preferences.wifiOnly,
      errorCode: null,
      errorMessage: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (task.state === 'READY') {
      task = await this.transitionTask(db, task, 'UPDATE_AVAILABLE');
    }
    task = await this.transitionTask(db, task, 'QUEUED', { packageId, contentVersion, errorCode: null, errorMessage: null });
    task = await this.transitionTask(db, task, 'DOWNLOADING');
    task = await this.transitionTask(db, task, 'VERIFYING');
    task = await this.transitionTask(db, task, 'INSTALLING');

    const installed = await this.packageManager.installPackageFromCourseData({
      accountId: input.accountId,
      packageId,
      courseDetail: input.courseDetail,
      lessons: input.lessons,
      assets: input.assets,
      entitlementCheck: input.entitlementCheck,
    });

    if (!installed.ok) {
      await this.transitionTask(db, task, 'FAILED', {
        errorCode: installed.error.code,
        errorMessage: installed.error.safeMessage,
      });
      return installed;
    }

    const readyTask = await this.transitionTask(db, task, 'READY', {
      bytesDownloaded: installed.data.totalBytes,
      totalBytes: installed.data.totalBytes,
      targetFileName: installed.data.fileName,
      errorCode: null,
      errorMessage: null,
    });
    return ok(readyTask);
  }

  private async executeTransfer(
    db: SqliteDriver,
    initialTask: DownloadTaskRecord,
    entitlementCheck?: (accountId: UserId, courseId: CourseId) => Promise<Result<boolean>>,
  ): Promise<Result<DownloadTaskRecord>> {
    if (!initialTask.sourceUrl || !initialTask.stagingPath) {
      const failed = await this.transitionTask(db, initialTask, 'FAILED', {
        errorCode: 'VALIDATION',
        errorMessage: 'İndirme kaynağı bulunamadı.',
      });
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'downloads.missingSource',
          safeMessage: failed.errorMessage ?? 'İndirme kaynağı eksik.',
          retryable: false,
        }),
      );
    }

    const key = this.taskKey(initialTask.accountId, initialTask.courseId);
    this.pausedSignals.delete(key);
    const controller = new AbortController();
    this.activeControllers.set(key, controller);

    let task =
      initialTask.state === 'DOWNLOADING'
        ? initialTask
        : await this.transitionTask(db, initialTask, 'DOWNLOADING', {
            errorCode: null,
            errorMessage: null,
          });

    try {
      const partPath = task.stagingPath!;
      const partInfo = await this.sandbox.fs.getInfo(partPath);
      let existingBytes = partInfo.exists ? partInfo.size : 0;

      // Sync SQLite offset with actual disk .part file
      if (existingBytes !== task.bytesDownloaded) {
        task = await this.saveTask(db, { ...task, bytesDownloaded: existingBytes, updatedAt: this.now() });
      }

      const sendRequest = async (offset: number, ifMatch?: string): Promise<DownloadHttpResponse> => {
        let receivedThisCall = 0;
        const response = await this.httpClient({
          url: task.sourceUrl!,
          rangeHeader: offset > 0 ? `bytes=${offset}-` : undefined,
          ifMatch: offset > 0 ? ifMatch : undefined,
          signal: controller.signal,
          onChunk: async (chunk, total) => {
            if (chunk.byteLength === 0) return;
            await this.sandbox.fs.writeBytes(partPath, chunk, {
              append: offset + receivedThisCall > 0,
            });
            receivedThisCall += chunk.byteLength;
            task = await this.saveTask(db, {
              ...task,
              bytesDownloaded: offset + receivedThisCall,
              totalBytes: total ?? task.totalBytes,
              updatedAt: this.now(),
            });
          },
        });
        // If custom httpClient did not invoke onChunk, write response.body directly
        if (receivedThisCall === 0 && response.body.byteLength > 0 && response.status !== 412) {
          await this.sandbox.fs.writeBytes(partPath, response.body, { append: offset > 0 });
          task = await this.saveTask(db, {
            ...task,
            bytesDownloaded: offset + response.body.byteLength,
            totalBytes: response.totalBytes ?? task.totalBytes,
            updatedAt: this.now(),
          });
        }
        return response;
      };

      let response = await sendRequest(existingBytes, task.etag ?? undefined);

      // Handle pause requested mid-transfer
      if (response.abortedByPause || this.pausedSignals.has(key)) {
        const latest = (await this.getTask(task.accountId, task.courseId)) ?? task;
        const paused =
          latest.state === 'PAUSED'
            ? await this.saveTask(db, {
                ...latest,
                etag: response.etag ?? latest.etag,
                totalBytes: response.totalBytes ?? latest.totalBytes,
                updatedAt: this.now(),
              })
            : await this.transitionTask(db, latest, 'PAUSED', {
                etag: response.etag ?? latest.etag,
                totalBytes: response.totalBytes ?? latest.totalBytes,
              });
        return ok(paused);
      }

      // Check if server ETag or contentVersion changed during resume (412 or mismatched ETag/version)
      const versionChanged =
        existingBytes > 0 &&
        (response.status === 412 ||
          (task.etag !== null && response.etag !== null && response.etag !== task.etag) ||
          (response.contentVersion !== null && response.contentVersion !== task.contentVersion) ||
          response.status === 200);

      if (versionChanged) {
        // Safely discard stale partial bytes and restart cleanly from byte 0
        await this.sandbox.fs.delete(partPath);
        existingBytes = 0;
        const newVersion = response.contentVersion ?? task.contentVersion;
        task = await this.saveTask(db, {
          ...task,
          bytesDownloaded: 0,
          etag: response.etag,
          contentVersion: newVersion,
          updatedAt: this.now(),
        });
        if (response.status === 412 || response.status === 206) {
          response = await sendRequest(0, undefined);
        } else if (response.status === 200 && response.body.byteLength > 0) {
          await this.sandbox.fs.writeBytes(partPath, response.body, { append: false });
          task = await this.saveTask(db, {
            ...task,
            bytesDownloaded: response.body.byteLength,
            totalBytes: response.totalBytes ?? response.body.byteLength,
            etag: response.etag,
            contentVersion: response.contentVersion ?? task.contentVersion,
            updatedAt: this.now(),
          });
        }
      } else if (response.etag && response.etag !== task.etag) {
        task = await this.saveTask(db, { ...task, etag: response.etag, updatedAt: this.now() });
      }

      // Transition DOWNLOADING -> VERIFYING -> INSTALLING -> READY
      task = await this.transitionTask(db, task, 'VERIFYING');
      const fullBytes = await this.sandbox.fs.readBytes(partPath);
      task = await this.transitionTask(db, task, 'INSTALLING');

      const installRes = await this.packageManager.installPackageFromBytes({
        accountId: task.accountId,
        courseId: task.courseId,
        packageBytes: fullBytes,
        etag: response.etag ?? task.etag,
        entitlementCheck,
      });

      if (!installRes.ok) {
        await this.sandbox.fs.delete(partPath);
        await this.transitionTask(db, task, 'FAILED', {
          errorCode: installRes.error.code,
          errorMessage: installRes.error.safeMessage,
        });
        return installRes;
      }

      // Clean temporary .part file after successful install
      await this.sandbox.fs.delete(partPath);

      const readyTask = await this.transitionTask(db, task, 'READY', {
        packageId: installRes.data.packageId,
        contentVersion: installRes.data.contentVersion,
        bytesDownloaded: installRes.data.totalBytes,
        totalBytes: installRes.data.totalBytes,
        etag: response.etag ?? task.etag,
        targetFileName: installRes.data.fileName,
        errorCode: null,
        errorMessage: null,
      });
      return ok(readyTask);
    } catch (caught) {
      if (this.pausedSignals.has(key)) {
        const latest = (await this.getTask(task.accountId, task.courseId)) ?? task;
        return ok(latest);
      }
      const appErr =
        caught instanceof AppError
          ? caught
          : new AppError({
              code: 'NETWORK',
              messageKey: 'downloads.transferFailed',
              safeMessage: 'İndirme sırasında hata oluştu.',
              retryable: true,
              details: { reason: caught instanceof Error ? caught.message.slice(0, 100) : 'unknown' },
            });
      const latest = (await this.getTask(task.accountId, task.courseId)) ?? task;
      if (latest.state !== 'CANCELLED' && latest.state !== 'PAUSED' && latest.state !== 'FAILED') {
        await this.transitionTask(db, latest, 'FAILED', {
          errorCode: appErr.code,
          errorMessage: appErr.safeMessage,
        });
      }
      return err(appErr);
    } finally {
      this.activeControllers.delete(key);
    }
  }

  async pauseDownload(accountId: UserId, courseId: CourseId): Promise<Result<DownloadTaskRecord>> {
    const dbRes = await this.requireDb(accountId);
    if (!dbRes.ok) return dbRes;
    const task = await this.getTask(accountId, courseId);
    if (!task) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'downloads.taskNotFound',
          safeMessage: 'Duraklatılacak indirme bulunamadı.',
          retryable: false,
        }),
      );
    }
    const key = this.taskKey(accountId, courseId);
    this.pausedSignals.add(key);
    this.activeControllers.get(key)?.abort();
    const paused = await this.transitionTask(dbRes.data, task, 'PAUSED');
    return ok(paused);
  }

  async resumeDownload(accountId: UserId, courseId: CourseId): Promise<Result<DownloadTaskRecord>> {
    const dbRes = await this.requireDb(accountId);
    if (!dbRes.ok) return dbRes;
    const task = await this.getTask(accountId, courseId);
    if (!task) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'downloads.taskNotFound',
          safeMessage: 'Devam ettirilecek indirme bulunamadı.',
          retryable: false,
        }),
      );
    }
    const remainingBytes =
      task.totalBytes !== null ? Math.max(0, task.totalBytes - task.bytesDownloaded) : null;
    const preflight = await this.assertPreflightGuards(remainingBytes, task.wifiOnly);
    if (!preflight.ok) return preflight;

    const queued = await this.transitionTask(dbRes.data, task, 'QUEUED', {
      errorCode: null,
      errorMessage: null,
    });
    return this.executeTransfer(dbRes.data, queued);
  }

  async cancelDownload(accountId: UserId, courseId: CourseId): Promise<Result<DownloadTaskRecord>> {
    const dbRes = await this.requireDb(accountId);
    if (!dbRes.ok) return dbRes;
    const task = await this.getTask(accountId, courseId);
    if (!task) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'downloads.taskNotFound',
          safeMessage: 'İptal edilecek indirme bulunamadı.',
          retryable: false,
        }),
      );
    }
    const key = this.taskKey(accountId, courseId);
    this.pausedSignals.delete(key);
    this.activeControllers.get(key)?.abort();

    if (task.stagingPath) {
      await this.sandbox.fs.delete(task.stagingPath);
    }

    const cancelled = await this.transitionTask(dbRes.data, task, 'CANCELLED', {
      bytesDownloaded: 0,
      errorCode: null,
      errorMessage: null,
    });
    return ok(cancelled);
  }

  async retryDownload(accountId: UserId, courseId: CourseId): Promise<Result<DownloadTaskRecord>> {
    const dbRes = await this.requireDb(accountId);
    if (!dbRes.ok) return dbRes;
    const task = await this.getTask(accountId, courseId);
    if (!task) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'downloads.taskNotFound',
          safeMessage: 'Tekrar denenecek indirme bulunamadı.',
          retryable: false,
        }),
      );
    }
    const preflight = await this.assertPreflightGuards(task.totalBytes, task.wifiOnly);
    if (!preflight.ok) return preflight;

    const queued = await this.transitionTask(dbRes.data, task, 'QUEUED', {
      errorCode: null,
      errorMessage: null,
    });
    return this.executeTransfer(dbRes.data, queued);
  }

  /**
   * Deletes ONLY the local `.beun` package & local download files (`READY/UPDATE_AVAILABLE/... -> DELETING -> NOT_DOWNLOADED`).
   * NEVER removes remote Supabase course enrollments or learner progress!
   */
  async deleteCoursePackage(accountId: UserId, courseId: CourseId): Promise<Result<void>> {
    const dbRes = await this.requireDb(accountId);
    if (!dbRes.ok) return dbRes;
    const db = dbRes.data;

    const key = this.taskKey(accountId, courseId);
    this.activeControllers.get(key)?.abort();

    const existing = await this.getTask(accountId, courseId);
    let deletingTask: DownloadTaskRecord | null = null;
    if (existing && existing.state !== 'NOT_DOWNLOADED') {
      deletingTask = await this.transitionTask(db, existing, 'DELETING');
    }

    if (existing?.stagingPath) {
      await this.sandbox.fs.delete(existing.stagingPath);
    }

    const delPkg = await this.packageManager.deleteCoursePackage(accountId, courseId);
    if (!delPkg.ok) {
      if (deletingTask) {
        await this.transitionTask(db, deletingTask, 'FAILED', {
          errorCode: delPkg.error.code,
          errorMessage: delPkg.error.safeMessage,
        });
      }
      return delPkg;
    }

    if (deletingTask) {
      await this.transitionTask(db, deletingTask, 'NOT_DOWNLOADED', {
        bytesDownloaded: 0,
        totalBytes: null,
        etag: null,
        errorCode: null,
        errorMessage: null,
      });
    }
    return ok(undefined);
  }

  async checkForUpdates(
    accountId: UserId,
    remoteVersions: Readonly<Record<CourseId, number>>,
  ): Promise<readonly DownloadTaskRecord[]> {
    const db = await this.getAccountDb(accountId);
    if (!db) return [];

    const tasks = await this.listTasks(accountId);
    const updated: DownloadTaskRecord[] = [];
    for (const task of tasks) {
      const remoteVer = remoteVersions[task.courseId];
      if (
        task.state === 'READY' &&
        typeof remoteVer === 'number' &&
        remoteVer > task.contentVersion
      ) {
        const next = await this.transitionTask(db, task, 'UPDATE_AVAILABLE');
        await this.packageManager.markPackageState(accountId, task.courseId, 'UPDATE_AVAILABLE', remoteVer);
        updated.push(next);
      } else {
        updated.push(task);
      }
    }
    return updated;
  }

  /**
   * Startup / post-crash reconciliation between SQLite download index and phone FileSystem:
   * - `DOWNLOADING` / `QUEUED` -> `PAUSED` (if `.part` file exists) or `FAILED` (if missing)
   * - `VERIFYING` / `INSTALLING` -> `FAILED` (incomplete atomic commit)
   * - `DELETING` -> finishes local cleanup & moves to `NOT_DOWNLOADED`
   * - `READY` / `UPDATE_AVAILABLE` whose `.beun` file disappeared on disk -> `FAILED` (`PACKAGE_FILE_MISSING`)
   * - Removes orphaned staging files in `Beun/staging/`
   */
  async reconcileOnStartup(accountId: UserId): Promise<DownloadReconciliationReport> {
    await this.sandbox.ensureLayout();
    const db = await this.getAccountDb(accountId);

    let interruptedMovedToPaused = 0;
    let interruptedMovedToFailed = 0;
    let missingPackagesMarkedFailed = 0;
    let orphanedStagingRemoved = 0;
    let completedDeletions = 0;
    let verifiedReadyCount = 0;

    if (db) {
      const tasks = await this.listTasks(accountId);
      for (const task of tasks) {
        if (task.state === 'DOWNLOADING' || task.state === 'QUEUED') {
          const hasPart = task.stagingPath ? await this.sandbox.fs.exists(task.stagingPath) : false;
          if (hasPart) {
            const info = await this.sandbox.fs.getInfo(task.stagingPath!);
            await this.transitionTask(db, task, 'PAUSED', { bytesDownloaded: info.size });
            interruptedMovedToPaused += 1;
          } else {
            await this.transitionTask(db, task, 'FAILED', {
              errorCode: 'NETWORK',
              errorMessage: 'Yarım kalan indirme dosyası bulunamadı.',
            });
            interruptedMovedToFailed += 1;
          }
        } else if (task.state === 'VERIFYING' || task.state === 'INSTALLING') {
          await this.transitionTask(db, task, 'FAILED', {
            errorCode: 'UNKNOWN',
            errorMessage: 'Paket kurulumu tamamlanmadan uygulama kapandı.',
          });
          interruptedMovedToFailed += 1;
        } else if (task.state === 'DELETING') {
          await this.packageManager.deleteCoursePackage(accountId, task.courseId);
          if (task.stagingPath) await this.sandbox.fs.delete(task.stagingPath);
          await this.transitionTask(db, task, 'NOT_DOWNLOADED', { bytesDownloaded: 0 });
          completedDeletions += 1;
        } else if (task.state === 'READY' || task.state === 'UPDATE_AVAILABLE') {
          const pkg = await this.packageManager.getInstalledPackage(accountId, task.courseId);
          const fileExists = pkg ? await this.sandbox.fs.exists(pkg.localUri) : false;
          if (!pkg || !fileExists) {
            await this.transitionTask(db, task, 'FAILED', {
              errorCode: 'NOT_FOUND',
              errorMessage: 'İndirilen paket cihazda bulunamadı.',
            });
            missingPackagesMarkedFailed += 1;
          } else {
            verifiedReadyCount += 1;
          }
        }
      }
    }

    // Clean any orphaned files left in Beun/staging/
    const stagingEntries = await this.sandbox.fs.listDirectory(this.sandbox.paths.stagingDir);
    for (const entry of stagingEntries) {
      await this.sandbox.fs.delete(entry.uri);
      orphanedStagingRemoved += 1;
    }

    return {
      accountId,
      interruptedMovedToPaused,
      interruptedMovedToFailed,
      missingPackagesMarkedFailed,
      orphanedStagingRemoved,
      completedDeletions,
      verifiedReadyCount,
    };
  }

  /**
   * Pauses/aborts all active downloads for an outgoing account during account switch / logout.
   */
  abortAccountTransfers(accountId: UserId): void {
    const prefix = `${accountId}::`;
    for (const [key, controller] of this.activeControllers.entries()) {
      if (key.startsWith(prefix)) {
        this.pausedSignals.add(key);
        controller.abort();
      }
    }
  }

  async pauseAllForAccount(accountId: UserId): Promise<void> {
    this.abortAccountTransfers(accountId);
  }
}
