import { QueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { isSupabaseConfigured } from '@/config/env';
import { AppError, err, ok, type AppErrorCode, type Result } from '@/contracts/errors';
import type {
  AuthSession,
  CanonicalQuizSubmission,
  DeviceTokenRegistration,
  OperationId,
  OutboxEnqueueInput,
  OutboxRecord,
  QuizDraft,
  QuizId,
  SaveStudyPlanInput,
  SetBookmarkInput,
  SignInInput,
  SyncStatusSnapshot,
  UserId,
} from '@/contracts/models';
import type { AuthRepository, AssessmentRepository, SyncOutboxPort } from '@/contracts/repositories';
import type { Database } from '@/data/supabase/database.types';
import { LocalAssessmentHttpRepository } from '@/features/assessment/data/localAssessmentHttpRepository';
import { SupabaseAssessmentExtrasRepository } from '@/features/assessment/data/supabaseAssessmentExtrasRepository';
import { SupabaseQuizHistoryRepository, type QuizHistoryListPort } from '@/features/assessment/data/supabaseQuizHistoryRepository';
import {
  createMemoryQuizDraftPort,
  SupabaseAssessmentRepository,
  type QuizDraftPort,
} from '@/features/assessment/data/supabaseAssessmentRepository';
import {
  SupabaseAuthRepository,
  type ExtendedAccessPolicyMode,
} from '@/features/auth/data/supabaseAuthRepository';
import { LocalAuthHttpRepository } from '@/features/auth/data/localAuthHttpRepository';
import { LocalBookmarkHttpRepository } from '@/features/bookmarks/data/localBookmarkHttpRepository';
import { getNativeAuthorityClient } from '@/features/local-authority/nativeAuthorityClient';
import { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { SupabaseCalendarRepository } from '@/features/calendar/data/supabaseCalendarRepository';
import { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { LocalCatalogHttpRepository } from '@/features/courses/data/localCatalogHttpRepository';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { SharedPublicCatalogRepository } from '@/features/courses/data/sharedPublicCatalogRepository';
import {
  BeunDownloadManager,
  BeunStorageManager,
  SupabaseDownloadRepository,
  type DownloadHttpClient,
  type NetworkConnectionType,
} from '@/features/downloads/data';
import { SupabaseGamificationRepository } from '@/features/gamification/data/supabaseGamificationRepository';
import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';
import { LocalLearningHttpRepository, type LocalLearningHttpPort } from '@/features/learning/data/localLearningHttpRepository';
import { LocalCurriculumService, type LocalCurriculumPort } from '@/features/learning/data/localCurriculumService';
import { LocalLearningPathHttpRepository, type LocalLearningPathPort } from '@/features/learning/data/localLearningPathHttpRepository';
import { LocalContentReportHttpRepository, type ContentReportInput } from '@/features/learning/data/localContentReportHttpRepository';
import { SupabaseContentReportsRepository, SupabaseLearningPathsRepository, SupabaseMiniProjectRepository } from '@/features/learning/data/supabaseStudentExtras';
import { LocalMiniProjectHttpRepository, type LocalMiniProjectPort } from '@/features/learning/data/localMiniProjectHttpRepository';
import { LocalQuizHistoryHttpRepository } from '@/features/assessment/data/localQuizHistoryHttpRepository';
import { LocalNotificationHttpRepository } from '@/features/notifications/data/localNotificationHttpRepository';
import { SupabaseNotificationRepository } from '@/features/notifications/data/supabaseNotificationRepository';
import { SupabasePersonalRepository } from '@/features/personal/data/supabasePersonalRepository';
import { LocalProfileHttpRepository } from '@/features/profile/data/localProfileHttpRepository';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { LocalStudioHttpRepository } from '@/features/studio/data/localStudioHttpRepository';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { TextDownloadManifestService } from '@/features/downloads/data/textDownloadManifest';
import { ScopedTextPackageStore } from '@/storage/beun/scopedTextPackageStore';
import { queueNoteMutation } from '@/storage/sqlite/noteMutationQueue';
import { LessonCompletionIntentStore, type LessonCompletionIntent } from '@/storage/sqlite/lessonCompletionIntent';
import { generateCorrelationId, mapSupabaseError } from '@/services/supabase/errorMapper';
import {
  AccountDbManager,
  BeunCacheEngine,
  BeunPackageManager,
  BeunSandbox,
  ExpoFileSystemAdapter,
  ExpoSqliteDriver,
  LocalStore,
  MemoryFileSystemAdapter,
  runMigrations,
  type FileSystemAdapter,
  type SqliteDriver,
} from '@/storage';
import {
  SqliteOutboxRepository,
  SyncCoordinator,
  type SyncRunOptions,
  type SyncRunSummary,
  type SyncTransport,
  type SyncTransportResult,
} from '@/sync';

/* -------------------------------------------------------------------------- */
/* Security Guards: Production Seed Guard & PII/Secret Telemetry Redaction    */
/* -------------------------------------------------------------------------- */

const SECRET_KEYS = new Set([
  'email',
  'useremail',
  'password',
  'rawpassword',
  'newpassword',
  'reauthtokenorpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'oauthtoken',
  'idtoken',
  'pushtoken',
  'jwt',
  'authorization',
  'apikey',
  'servicerole',
  'supabaseservicerolekey',
  'secret',
  'clientsecret',
  'iscorrect',
  'matchkey',
]);

const QUIZ_ANSWER_KEYS = new Set([
  'answers',
  'panswers',
  'answersjson',
  'responsejson',
  'selectedoptionid',
  'selectedoptionids',
  'orderedoptionids',
  'pairs',
]);

const QUIZ_ANSWER_TYPES = new Set([
  'single',
  'multiple',
  'boolean',
  'fill',
  'ordering',
  'matching',
  'image',
  'multi',
  'truefalse',
]);

const JWT_REGEX = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const BEARER_REGEX = /Bearer\s+[A-Za-z0-9._-]+/gi;
const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SUPABASE_SECRET_REGEX = /\bsb_secret_[A-Za-z0-9_-]+\b/g;
const QUERY_SECRET_REGEX = /([?&](?:code|access_token|refresh_token|token|id_token)=)[^&\s]+/gi;

function normalizeKeyName(key: string): string {
  return key.toLowerCase().replace(/[-_]/g, '');
}

function redactString(value: string): string {
  return value
    .replace(JWT_REGEX, '[REDACTED_JWT]')
    .replace(BEARER_REGEX, 'Bearer [REDACTED_TOKEN]')
    .replace(SUPABASE_SECRET_REGEX, '[REDACTED_SECRET]')
    .replace(EMAIL_REGEX, '[REDACTED_EMAIL]')
    .replace(QUERY_SECRET_REGEX, '$1[REDACTED]');
}

function redactValueInternal(
  value: unknown,
  seen: WeakSet<object>,
  depth: number,
): unknown {
  if (depth > 16) {
    return '[TRUNCATED]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (value instanceof Error) {
    const out: Record<string, unknown> = {
      name: value.name,
      message: redactString(value.message),
    };
    if (value instanceof AppError) {
      out.code = value.code;
      out.messageKey = value.messageKey;
      out.correlationId = value.correlationId;
      out.causeCode = value.causeCode;
      out.retryable = value.retryable;
    }
    return out;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactValueInternal(item, seen, depth + 1));
  }

  const record = value as Record<string, unknown>;
  const isQuizAnswerObject =
    typeof record.type === 'string' && QUIZ_ANSWER_TYPES.has(record.type);

  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(record)) {
    const norm = normalizeKeyName(key);
    if (QUIZ_ANSWER_KEYS.has(norm)) {
      out[key] = '[REDACTED_QUIZ_ANSWERS]';
      continue;
    }
    if (isQuizAnswerObject && (norm === 'text' || norm === 'selection')) {
      out[key] = '[REDACTED_QUIZ_ANSWERS]';
      continue;
    }
    if (SECRET_KEYS.has(norm)) {
      out[key] = '[REDACTED]';
      continue;
    }
    out[key] = redactValueInternal(nested, seen, depth + 1);
  }
  return out;
}

/**
 * Redacts PII (emails), credentials/tokens (passwords, JWTs, access/refresh tokens,
 * service_role keys, callback auth codes), and private quiz answer payloads from
 * telemetry/log objects before emission.
 */
export function redactTelemetry<T = unknown>(payload: T): T {
  return redactValueInternal(payload, new WeakSet<object>(), 0) as T;
}

/**
 * Rejects local dev/test seed or fixture injection when running in production.
 */
export function assertNoDevSeedInProduction(
  envInput: Readonly<Record<string, string | undefined>> = process.env,
): void {
  const nodeEnv = envInput.NODE_ENV?.trim().toLowerCase();
  const appEnv = envInput.EXPO_PUBLIC_APP_ENV?.trim().toLowerCase();
  if (nodeEnv === 'production' || appEnv === 'production') {
    throw new AppError({
      code: 'FORBIDDEN',
      messageKey: 'config.devSeedForbiddenInProd',
      safeMessage: 'Üretim ortamında geliştirme veya test verisi enjekte edilemez.',
      retryable: false,
      causeCode: 'DEV_SEED_FORBIDDEN_IN_PROD',
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Structured Logger                                                          */
/* -------------------------------------------------------------------------- */

export interface StructuredLogEntry {
  readonly timestamp: string;
  readonly level: 'info' | 'warn' | 'error';
  readonly event: string;
  readonly correlationId: string;
  readonly code: AppErrorCode | null;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface StructuredLogger {
  info(event: string, metadata?: Readonly<Record<string, unknown>>, correlationId?: string): void;
  warn(event: string, metadata?: Readonly<Record<string, unknown>>, correlationId?: string): void;
  error(
    event: string,
    error: unknown,
    metadata?: Readonly<Record<string, unknown>>,
    correlationId?: string,
  ): void;
}

/**
 * Creates a structured logger that guarantees all log entries pass through `redactTelemetry`.
 */
export function createStructuredLogger(
  sink: (entry: StructuredLogEntry) => void = () => {},
): StructuredLogger {
  const emit = (
    level: StructuredLogEntry['level'],
    event: string,
    code: AppErrorCode | null,
    metadata: Readonly<Record<string, unknown>>,
    correlationId?: string,
  ) => {
    sink({
      timestamp: new Date().toISOString(),
      level,
      event,
      correlationId: correlationId ?? generateCorrelationId(),
      code,
      metadata: redactTelemetry(metadata),
    });
  };

  return {
    info(event, metadata = {}, correlationId) {
      emit('info', event, null, metadata, correlationId);
    },
    warn(event, metadata = {}, correlationId) {
      emit('warn', event, null, metadata, correlationId);
    },
    error(event, rawError, metadata = {}, correlationId) {
      const appErr = rawError instanceof AppError ? rawError : mapSupabaseError(rawError);
      emit(
        'error',
        event,
        appErr.code,
        {
          ...metadata,
          messageKey: appErr.messageKey,
          causeCode: appErr.causeCode,
        },
        correlationId ?? appErr.correlationId ?? undefined,
      );
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Request Lifecycle, Cancellation, Timeout & Retry Classification            */
/* -------------------------------------------------------------------------- */

export interface RetryClassification {
  readonly retryable: boolean;
  readonly category: 'TRANSIENT' | 'AUTH' | 'CONFLICT' | 'TERMINAL';
  /** Invariant: never rotate operationId or clientAttemptId on transient/timeout retries. */
  readonly rotateIdempotencyKey: false;
}

/**
 * Classifies an `AppError` for retry vs terminal UX while preserving idempotency keys.
 */
export function classifyErrorRetry(error: AppError): RetryClassification {
  if (error.causeCode === 'ABORT_ERR') {
    return {
      retryable: false,
      category: 'TERMINAL',
      rotateIdempotencyKey: false,
    };
  }
  switch (error.code) {
    case 'NETWORK':
    case 'RATE_LIMIT':
    case 'UNKNOWN':
    case 'PENDING':
      return {
        retryable: error.retryable,
        category: 'TRANSIENT',
        rotateIdempotencyKey: false,
      };
    case 'AUTH_REQUIRED':
      return {
        retryable: false,
        category: 'AUTH',
        rotateIdempotencyKey: false,
      };
    case 'CONFLICT':
      return {
        retryable: false,
        category: 'CONFLICT',
        rotateIdempotencyKey: false,
      };
    case 'FORBIDDEN':
    case 'NOT_FOUND':
    case 'VALIDATION':
      return {
        retryable: false,
        category: 'TERMINAL',
        rotateIdempotencyKey: false,
      };
  }
}

export interface RequestLifecycleOptions {
  readonly accountScope?: AccountScopeManager;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly correlationId?: string;
  readonly logger?: StructuredLogger;
  readonly operationName?: string;
}

/**
 * Wraps an async repository/network operation with account-scope cancellation,
 * bounded timeout (`UNKNOWN` without key rotation), and safe redacted telemetry.
 */
export async function withRequestLifecycle<T>(
  options: RequestLifecycleOptions,
  fn: (ctx: { readonly signal: AbortSignal; readonly correlationId: string }) => Promise<Result<T>>,
): Promise<Result<T>> {
  const correlationId = options.correlationId ?? generateCorrelationId();
  const controller = new AbortController();
  const scopeSignal = options.accountScope?.getAbortSignal();
  const callerSignal = options.signal;
  const initialEpoch = options.accountScope?.getEpoch();

  let timedOut = false;
  let abortedByScope = false;

  const onScopeAbort = () => {
    abortedByScope = true;
    controller.abort('account_switched');
  };
  const onCallerAbort = () => {
    controller.abort('caller_aborted');
  };

  if (scopeSignal?.aborted) {
    abortedByScope = true;
    controller.abort('account_switched');
  } else {
    scopeSignal?.addEventListener('abort', onScopeAbort, { once: true });
  }

  if (callerSignal?.aborted) {
    controller.abort('caller_aborted');
  } else {
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? new Promise<Result<T>>((resolve) => {
          timeoutHandle = setTimeout(() => {
            timedOut = true;
            controller.abort('request_timeout');
            resolve(
              err(
                new AppError({
                  code: 'UNKNOWN',
                  messageKey: 'error.timeout',
                  safeMessage: 'İstek zaman aşımına uğradı. İşlem durumu kontrol ediliyor.',
                  retryable: true,
                  correlationId,
                  causeCode: 'REQUEST_TIMEOUT',
                }),
              ),
            );
          }, options.timeoutMs);
          if (typeof (timeoutHandle as { unref?: () => void }).unref === 'function') {
            (timeoutHandle as { unref: () => void }).unref();
          }
        })
      : null;

  try {
    if (abortedByScope || callerSignal?.aborted) {
      return err(
        new AppError({
          code: 'NETWORK',
          messageKey: 'error.aborted',
          safeMessage: 'İstek iptal edildi.',
          retryable: false,
          correlationId,
          causeCode: 'ABORT_ERR',
        }),
      );
    }

    const workPromise = fn({ signal: controller.signal, correlationId });
    const result = timeoutPromise
      ? await Promise.race([workPromise, timeoutPromise])
      : await workPromise;

    if (
      !timedOut &&
      (abortedByScope ||
        (initialEpoch !== undefined && options.accountScope?.getEpoch() !== initialEpoch))
    ) {
      return err(
        new AppError({
          code: 'NETWORK',
          messageKey: 'error.aborted',
          safeMessage: 'İstek hesap değişikliği nedeniyle iptal edildi.',
          retryable: false,
          correlationId,
          causeCode: 'ABORT_ERR',
        }),
      );
    }

    if (!result.ok && options.logger) {
      options.logger.error(
        options.operationName ? `${options.operationName}.failed` : 'request.failed',
        result.error,
        {},
        correlationId,
      );
    }

    return result;
  } catch (caught) {
    if (timedOut) {
      return err(
        new AppError({
          code: 'UNKNOWN',
          messageKey: 'error.timeout',
          safeMessage: 'İstek zaman aşımına uğradı.',
          retryable: true,
          correlationId,
          causeCode: 'REQUEST_TIMEOUT',
        }),
      );
    }
    const mapped = mapSupabaseError(caught, correlationId);
    options.logger?.error(
      options.operationName ? `${options.operationName}.exception` : 'request.exception',
      mapped,
      {},
      correlationId,
    );
    return err(mapped);
  } finally {
    if (timeoutHandle !== null) {
      clearTimeout(timeoutHandle);
    }
    scopeSignal?.removeEventListener('abort', onScopeAbort);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

/* -------------------------------------------------------------------------- */
/* Account-Scoped SQLite Draft & Outbox Runtime Bridges                       */
/* -------------------------------------------------------------------------- */

interface ActiveAccountRuntime {
  readonly accountId: UserId;
  readonly db: SqliteDriver;
  readonly localStore: LocalStore;
  readonly outbox: SqliteOutboxRepository;
  readonly completionIntents: LessonCompletionIntentStore;
  readonly syncCoordinator: SyncCoordinator;
  readonly unregisterCancel: () => void;
}

class AccountScopedQuizDraftPort implements QuizDraftPort {
  private readonly fallback = createMemoryQuizDraftPort();
  private readonly getRuntime: (accountId: UserId) => Promise<ActiveAccountRuntime | null>;

  constructor(getRuntime: (accountId: UserId) => Promise<ActiveAccountRuntime | null>) {
    this.getRuntime = getRuntime;
  }

  async loadDraft(
    accountId: UserId,
    quizId: QuizId,
    quizVersion: number,
  ): Promise<Result<QuizDraft | null>> {
    const runtime = await this.getRuntime(accountId);
    if (!runtime) {
      return this.fallback.loadDraft(accountId, quizId, quizVersion);
    }
    const draft = await runtime.localStore.loadQuizDraft(quizId, quizVersion);
    return ok(draft);
  }

  async saveDraft(draft: QuizDraft): Promise<Result<QuizDraft>> {
    const runtime = await this.getRuntime(draft.accountId);
    if (!runtime) {
      return this.fallback.saveDraft(draft);
    }
    const saved = await runtime.localStore.saveQuizDraft(draft);
    return ok(saved);
  }

  async clearDraft(accountId: UserId, quizId: QuizId, quizVersion: number): Promise<Result<void>> {
    const runtime = await this.getRuntime(accountId);
    if (!runtime) {
      return this.fallback.clearDraft(accountId, quizId, quizVersion);
    }
    await runtime.localStore.clearQuizDraft(quizId, quizVersion);
    return ok(undefined);
  }
}

class AccountScopedSyncOutboxPort implements SyncOutboxPort {
  private readonly getRuntime: (accountId: UserId) => Promise<ActiveAccountRuntime | null>;

  constructor(getRuntime: (accountId: UserId) => Promise<ActiveAccountRuntime | null>) {
    this.getRuntime = getRuntime;
  }

  private async requireOutbox(accountId: UserId): Promise<Result<SqliteOutboxRepository>> {
    const runtime = await this.getRuntime(accountId);
    if (!runtime) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'sync.accountMismatch',
          safeMessage: 'Aktif olmayan hesap için çevrimdışı kuyruk kullanılamaz.',
          retryable: false,
          causeCode: 'ACCOUNT_OUTBOX_ISOLATED',
        }),
      );
    }
    return ok(runtime.outbox);
  }

  async enqueue<TPayload>(
    input: OutboxEnqueueInput<TPayload>,
  ): Promise<Result<OutboxRecord<TPayload>>> {
    const outboxRes = await this.requireOutbox(input.accountId);
    if (!outboxRes.ok) return outboxRes;
    return outboxRes.data.enqueue(input);
  }

  async claimNextBatch(
    accountId: UserId,
    limit: number,
  ): Promise<Result<readonly OutboxRecord[]>> {
    const outboxRes = await this.requireOutbox(accountId);
    if (!outboxRes.ok) return outboxRes;
    return outboxRes.data.claimNextBatch(accountId, limit);
  }

  async recoverStaleInFlight(accountId: UserId, olderThanUtc: string): Promise<Result<number>> {
    const outboxRes = await this.requireOutbox(accountId);
    if (!outboxRes.ok) return outboxRes;
    return outboxRes.data.recoverStaleInFlight(accountId, olderThanUtc);
  }

  async markVerified(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly expectedRevision: number;
    readonly verifiedAtUtc: string;
  }): Promise<Result<void>> {
    const outboxRes = await this.requireOutbox(input.accountId);
    if (!outboxRes.ok) return outboxRes;
    return outboxRes.data.markVerified(input);
  }

  async markRetryable(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly errorCode: AppErrorCode;
    readonly nextRetryAtUtc: string;
  }): Promise<Result<void>> {
    const outboxRes = await this.requireOutbox(input.accountId);
    if (!outboxRes.ok) return outboxRes;
    return outboxRes.data.markRetryable(input);
  }

  async markConflict(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly errorCode: AppErrorCode;
  }): Promise<Result<void>> {
    const outboxRes = await this.requireOutbox(input.accountId);
    if (!outboxRes.ok) return outboxRes;
    return outboxRes.data.markConflict(input);
  }

  async markTerminal(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly errorCode: AppErrorCode;
  }): Promise<Result<void>> {
    const outboxRes = await this.requireOutbox(input.accountId);
    if (!outboxRes.ok) return outboxRes;
    return outboxRes.data.markTerminal(input);
  }

  async getStatusSnapshot(accountId: UserId): Promise<Result<SyncStatusSnapshot>> {
    const outboxRes = await this.requireOutbox(accountId);
    if (!outboxRes.ok) return outboxRes;
    return outboxRes.data.getStatusSnapshot(accountId);
  }

  async purgeAccountOutbox(accountId: UserId): Promise<Result<void>> {
    const outboxRes = await this.requireOutbox(accountId);
    if (!outboxRes.ok) return outboxRes;
    return outboxRes.data.purgeAccountOutbox(accountId);
  }
}

/* -------------------------------------------------------------------------- */
/* Application Service Container                                              */
/* -------------------------------------------------------------------------- */

export interface CreateAppServicesOptions {
  readonly client?: SupabaseClient<Database>;
  readonly dbManager?: AccountDbManager;
  readonly dbBaseDir?: string;
  readonly openSqliteDriver?: (filePath: string) => Promise<SqliteDriver>;
  readonly fileSystem?: FileSystemAdapter;
  readonly sandbox?: BeunSandbox;
  readonly downloadHttpClient?: DownloadHttpClient;
  readonly getNetworkType?: () => NetworkConnectionType;
  readonly accountScope?: AccountScopeManager;
  readonly queryClient?: QueryClient;
  readonly accessPolicyMode?: ExtendedAccessPolicyMode;
  readonly allowedUniversityDomains?: readonly string[];
  readonly pushEnabled?: boolean;
  readonly downloadsEnabled?: boolean;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly devSeed?: unknown;
  readonly onTelemetry?: (entry: StructuredLogEntry) => void;
  readonly now?: () => Date;
  readonly random?: () => number;
}

export interface AppServices {
  readonly accountScope: AccountScopeManager;
  readonly queryClient: QueryClient;
  readonly dbManager: AccountDbManager | null;
  readonly sandbox: BeunSandbox;
  readonly cacheEngine: BeunCacheEngine;
  readonly packageManager: BeunPackageManager;
  readonly downloadManager: BeunDownloadManager;
  readonly storageManager: BeunStorageManager;
  readonly logger: StructuredLogger;

  readonly auth: AuthRepository;
  readonly catalog: SupabaseCatalogRepository;
  /** Read-only local public catalog, enabled only by the explicit Expo Web dev proxy flag. */
  readonly publicCatalog?: PublicCatalogRepository | null;
  readonly learning: SupabaseLearningRepository;
  readonly localLearning?: LocalLearningHttpPort | null;
  /** Enrolled-course module/lesson/progress reads over the local authority; no Supabase path. */
  readonly localCurriculum?: LocalCurriculumPort | null;
  /** Learning path discovery/join/progress over the local authority. */
  readonly learningPaths?: LocalLearningPathPort | null;
  readonly quizHistory?: QuizHistoryListPort | null;
  readonly contentReports?: { submit(input: ContentReportInput): Promise<Result<{ readonly id: string }>> } | null;
  /** Guided mini projects (guided practice, user-declared completion). */
  readonly miniProjects?: LocalMiniProjectPort | null;
  readonly assessment: AssessmentRepository;
  readonly localAssessment?: LocalAssessmentHttpRepository | null;
  /** Practice/final/completion RPCs (0015); null in local authority mode. */
  readonly assessmentExtras?: SupabaseAssessmentExtrasRepository | null;
  readonly gamification: SupabaseGamificationRepository;
  readonly bookmarks: SupabaseBookmarkRepository;
  readonly calendar: SupabaseCalendarRepository;
  readonly notifications: SupabaseNotificationRepository;
  readonly profile: SupabaseProfileRepository;
  readonly downloads: SupabaseDownloadRepository;
  readonly textDownloadManifest: TextDownloadManifestService;
  readonly scopedTextPackages: ScopedTextPackageStore;
  readonly personal: SupabasePersonalRepository;
  readonly studio: StudioAdminRepository;
  readonly draftPort: QuizDraftPort;
  readonly outboxPort: SyncOutboxPort | null;

  transitionAccount(nextAccountId: UserId | null): Promise<void>;
  signInWithPassword(input: SignInInput): Promise<Result<AuthSession>>;
  registerPushToken(registration: DeviceTokenRegistration): Promise<Result<void>>;
  signOutAndCleanup(options?: {
    readonly clearPendingOnConfirm?: boolean;
    readonly pushToken?: string;
  }): Promise<Result<void>>;
  getActiveLocalStore(): LocalStore | null;
  getActiveOutbox(): SqliteOutboxRepository | null;
  getSyncCoordinator(): SyncCoordinator | null;
  getLessonCompletionIntent(accountId: UserId, lessonId: string): Promise<Result<LessonCompletionIntent | null>>;
  syncNow(options?: SyncRunOptions): Promise<SyncRunSummary | null>;
  dispose(): Promise<void>;
}

function createDefaultFileSystemAdapter(): FileSystemAdapter {
  try {
    return new ExpoFileSystemAdapter();
  } catch {
    return new MemoryFileSystemAdapter();
  }
}

/**
 * Unified B1–B3 + D3 + R1 runtime factory wiring domain repositories, SQLite per-account
 * isolation, 4-layer L1-L4 CacheEngine, .beun PackageManager, 11-state DownloadManager,
 * StorageManager, SyncCoordinator outbox replay, push token lifecycle, and redacted logging.
 */
export function createAppServices(options: CreateAppServicesOptions = {}): AppServices {
  if (options.devSeed !== undefined) {
    assertNoDevSeedInProduction(options.env ?? process.env);
  }

  const logger = createStructuredLogger(options.onTelemetry);
  const accountScope = options.accountScope ?? new AccountScopeManager();
  const queryClient =
    options.queryClient ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: 1, staleTime: 30_000 },
      },
    });

  const sandbox = options.sandbox ?? new BeunSandbox(options.fileSystem ?? createDefaultFileSystemAdapter());

  const dbManager =
    options.dbManager ??
    (options.openSqliteDriver || (Platform.OS !== 'web' && (options.env?.NODE_ENV ?? process.env.NODE_ENV) !== 'test')
      ? new AccountDbManager({
          baseDir: options.dbBaseDir ?? '',
          openDriver: options.openSqliteDriver ?? ExpoSqliteDriver.open,
        })
      : null);

  let publicDbMigrated = false;
  let activeRuntime: ActiveAccountRuntime | null = null;
  let transitionChain: Promise<void> = Promise.resolve();
  let transitionGeneration = 0;
  let accountRuntimeReady = true;
  let settledAccountId = accountScope.getAccountId();
  let requestedAccountId: UserId | null | undefined = settledAccountId;
  let activePushToken: { accountId: UserId; token: string } | null = null;

  const ensurePublicDb = async (): Promise<SqliteDriver | null> => {
    if (!dbManager) return null;
    const publicDb = await dbManager.getPublicDb();
    if (!publicDbMigrated) {
      await runMigrations(publicDb);
      publicDbMigrated = true;
    }
    return publicDb;
  };

  const ensureAccountRuntime = async (
    accountId: UserId,
    transitionToken?: number,
  ): Promise<ActiveAccountRuntime | null> => {
    if (!dbManager) {
      return null;
    }
    const transitionAccess = transitionToken !== undefined && transitionToken === transitionGeneration;
    if (!accountRuntimeReady && !transitionAccess) return null;
    const request = accountScope.captureRequestContext();
    const isRequestCurrent = () =>
      accountScope.getAccountId() === accountId && !accountScope.isStale(request.epoch, request.signal);
    if (!isRequestCurrent()) {
      return null;
    }
    if (activeRuntime && activeRuntime.accountId === accountId) {
      return activeRuntime;
    }

    const publicDb = await ensurePublicDb();
    if (!publicDb || !isRequestCurrent()) return null;

    let accountDb: SqliteDriver;
    try {
      accountDb = await dbManager.openAccountDb(accountId);
    } catch (error) {
      if (!isRequestCurrent()) return null;
      throw error;
    }
    if (!isRequestCurrent() || dbManager.getActiveAccountId() !== accountId) return null;
    await runMigrations(accountDb);
    if (!isRequestCurrent() || dbManager.getActiveAccountId() !== accountId) return null;
    if (activeRuntime?.accountId === accountId) return activeRuntime;

    const localStore = new LocalStore({
      publicDb,
      accountDb,
      accountId,
    });
    const outbox = new SqliteOutboxRepository(accountDb);
    const syncCoordinator = new SyncCoordinator({
      accountId,
      db: accountDb,
      outbox,
      localStore,
      transport: syncTransport,
      random: options.random,
    });
    const unregisterCancel = dbManager.registerCancelHandler(accountId, () => {
      syncCoordinator.cancel();
    });

    activeRuntime = {
      accountId,
      db: accountDb,
      localStore,
      outbox,
      completionIntents: new LessonCompletionIntentStore(accountDb, outbox),
      syncCoordinator,
      unregisterCancel,
    };
    return activeRuntime;
  };

  const resolveActiveAccountDb = async (accountId: UserId): Promise<SqliteDriver | null> => {
    const rt = await ensureAccountRuntime(accountId);
    return rt?.db ?? null;
  };

  const resolveActiveOutbox = async (accountId: UserId): Promise<SqliteOutboxRepository | null> => {
    const rt = await ensureAccountRuntime(accountId);
    return rt?.outbox ?? null;
  };

  const packageManager = new BeunPackageManager({
    sandbox,
    getAccountDb: resolveActiveAccountDb,
    now: options.now ? () => options.now!().toISOString() : undefined,
  });
  const textDownloadManifest = new TextDownloadManifestService({ client: options.client, accountScope });
  const scopedTextPackages = new ScopedTextPackageStore({ accountScope, manifestService: textDownloadManifest, sandbox, getAccountDb: resolveActiveAccountDb });

  const cacheEngine = new BeunCacheEngine({
    sandbox,
    getPublicDb: ensurePublicDb,
    getAccountDb: resolveActiveAccountDb,
    getOutbox: resolveActiveOutbox,
    packageManager,
    now: options.now,
    random: options.random,
  });

  const downloadManager = new BeunDownloadManager({
    sandbox,
    packageManager,
    getAccountDb: resolveActiveAccountDb,
    httpClient: options.downloadHttpClient,
    getNetworkType: options.getNetworkType,
    now: options.now ? () => options.now!().toISOString() : undefined,
  });

  const storageManager = new BeunStorageManager({
    sandbox,
    cacheEngine,
    packageManager,
    getAccountDb: resolveActiveAccountDb,
    getPublicDb: ensurePublicDb,
  });

  const draftPort: QuizDraftPort = dbManager
    ? new AccountScopedQuizDraftPort(ensureAccountRuntime)
    : createMemoryQuizDraftPort();

  const outboxPort: SyncOutboxPort | null = dbManager
    ? new AccountScopedSyncOutboxPort(ensureAccountRuntime)
    : null;

  const webLocalAuthorityEnabled = Platform.OS === 'web' &&
    (options.env?.NODE_ENV ?? process.env.NODE_ENV) === 'development' &&
    (options.env?.EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY ?? process.env.EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY) === '1';
  // Supabase-only production: the in-process SQLite authority is a dev/test harness
  // and must never be the runtime backend of a release build.
  const nativeEnv = (options.env?.NODE_ENV ?? process.env.NODE_ENV)?.trim().toLowerCase();
  const nativeLocalAuthorityEnabled = Platform.OS !== 'web'
    && nativeEnv === 'development'
    && (typeof __DEV__ !== 'boolean' || __DEV__);
  const localAuthorityEnabled = webLocalAuthorityEnabled || nativeLocalAuthorityEnabled;
  const nativeFetcher: ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) | undefined =
    nativeLocalAuthorityEnabled
      ? async (input, init) => (await getNativeAuthorityClient()).fetcher()(input, init)
      : undefined;
  const localFetchOptions = nativeFetcher ? { fetcher: nativeFetcher } : {};
  const localCatalog = localAuthorityEnabled ? new LocalCatalogHttpRepository(localFetchOptions) : null;
  const localLearningRepository = localAuthorityEnabled ? new LocalLearningHttpRepository(localFetchOptions) : null;
  const learningPathRepo: LocalLearningPathPort | null = localAuthorityEnabled
    ? new LocalLearningPathHttpRepository(localFetchOptions)
    : new SupabaseLearningPathsRepository({ client: options.client, accountScope });
  const localQuizHistory = localAuthorityEnabled ? new LocalQuizHistoryHttpRepository(localFetchOptions) : null;
  const supabaseQuizHistory = localAuthorityEnabled
    ? null
    : new SupabaseQuizHistoryRepository({ client: options.client, accountScope });
  const localContentReports = localAuthorityEnabled ? new LocalContentReportHttpRepository(localFetchOptions) : null;
  const contentReportRepo = localContentReports
    ?? (localAuthorityEnabled ? null : new SupabaseContentReportsRepository({ client: options.client }));
  const localMiniProjects = localAuthorityEnabled ? new LocalMiniProjectHttpRepository(localFetchOptions) : null;
  const miniProjectRepo = localMiniProjects
    ?? (localAuthorityEnabled ? null : new SupabaseMiniProjectRepository({ client: options.client, accountScope }));
  const localCurriculum: LocalCurriculumPort | null =
    localCatalog && localLearningRepository
      ? new LocalCurriculumService({ catalog: localCatalog, learning: localLearningRepository })
      : null;
  const auth: AuthRepository = localAuthorityEnabled ? new LocalAuthHttpRepository(nativeFetcher ? { fetch: nativeFetcher as typeof fetch } : {}) : new SupabaseAuthRepository({
    client: options.client,
    accountScope,
    queryClient,
    accessPolicyMode: options.accessPolicyMode,
    allowedUniversityDomains: options.allowedUniversityDomains,
  });

  const catalog = new SupabaseCatalogRepository({
    client: options.client,
    accountScope,
    cacheEngine,
    packageManager,
  });

  const learning = new SupabaseLearningRepository({
    client: options.client,
    accountScope,
    outbox: outboxPort ?? undefined,
    completionIntent: dbManager ? {
      get: async (accountId, lessonId) => {
        try {
          const rt = await ensureAccountRuntime(accountId);
          if (!rt || accountScope.getAccountId() !== accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'storage.accountUnavailable', safeMessage: 'Hesap kullanılamıyor.' }));
          const intent = await rt.completionIntents.get(accountId, lessonId);
          if (accountScope.getAccountId() !== accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'storage.accountUnavailable', safeMessage: 'Hesap değişti.' }));
          return ok(intent);
        } catch (error) { return err(error instanceof AppError ? error : new AppError({ code: 'UNKNOWN', messageKey: 'storage.readFailed', safeMessage: 'İşlem durumu okunamadı.' })); }
      },
      enqueue: async (accountId, lessonId, operationId) => {
        try {
          const rt = await ensureAccountRuntime(accountId);
          if (!rt || accountScope.getAccountId() !== accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'storage.accountUnavailable', safeMessage: 'Hesap kullanılamıyor.' }));
          const intent = await rt.completionIntents.enqueue(accountId, lessonId, operationId);
          if (accountScope.getAccountId() !== accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'storage.accountUnavailable', safeMessage: 'Hesap değişti.' }));
          return ok(intent);
        } catch (error) { return err(error instanceof AppError ? error : new AppError({ code: 'UNKNOWN', messageKey: 'storage.writeFailed', safeMessage: 'İşlem cihazda saklanamadı.' })); }
      },
    } : undefined,
    queueNoteMutation: dbManager ? async (operation) => {
      const rt = await ensureAccountRuntime(operation.accountId);
      if (!rt || accountScope.getAccountId() !== operation.accountId) {
        return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'storage.accountUnavailable', safeMessage: 'Not hesabı kullanılamıyor.' }));
      }
      try {
        const existing = await rt.localStore.getNoteLocal(operation.entityId);
        const payload = operation.payload as { lessonId?: string; body?: string };
        if (operation.kind === 'note_delete' && !existing) {
          return err(new AppError({ code: 'NOT_FOUND', messageKey: 'learning.noteNotFound', safeMessage: 'Cihazda silinecek not bulunamadı.' }));
        }
        if (operation.kind === 'note_upsert' && (typeof payload.lessonId !== 'string' || typeof payload.body !== 'string')) {
          return err(new AppError({ code: 'VALIDATION', messageKey: 'learning.invalidNoteInput', safeMessage: 'Not verisi geçersiz.' }));
        }
        const timestamp = options.now?.().toISOString() ?? new Date().toISOString();
        const note = {
          id: operation.entityId, profileId: operation.accountId,
          lessonId: existing?.lessonId ?? payload.lessonId!, body: payload.body ?? existing!.body,
          revision: operation.revision, deletedAt: operation.kind === 'note_delete' ? timestamp : null,
          createdAt: existing?.createdAt ?? timestamp, updatedAt: timestamp,
        };
        if (accountScope.getAccountId() !== operation.accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'storage.accountUnavailable', safeMessage: 'Not hesabı değişti.' }));
        await queueNoteMutation({ db: rt.db, store: rt.localStore, outbox: rt.outbox, accountId: operation.accountId, note, operation });
        return ok(undefined);
      } catch (error) {
        return err(error instanceof AppError ? error : new AppError({ code: 'UNKNOWN', messageKey: 'storage.noteWriteFailed', safeMessage: 'Not cihazda saklanamadı.' }));
      }
    } : undefined,
    getLocalStore: () => activeRuntime?.localStore ?? null,
    cacheEngine,
    now: options.now ? () => options.now!().toISOString() : undefined,
  });

  const localAssessment = localAuthorityEnabled
    ? new LocalAssessmentHttpRepository({ accountScope, draftPort, ...localFetchOptions })
    : null;
  const supabaseAssessment = new SupabaseAssessmentRepository({
    client: options.client,
    accountScope,
    draftPort,
    outbox: outboxPort ?? undefined,
  });
  const assessment: AssessmentRepository = localAssessment ?? supabaseAssessment;
  const assessmentExtras = localAuthorityEnabled
    ? null
    : new SupabaseAssessmentExtrasRepository({ client: options.client, accountScope });

  const gamification = new SupabaseGamificationRepository({
    client: options.client,
    accountScope,
    now: options.now,
  });

  const bookmarks = localAuthorityEnabled
    ? new LocalBookmarkHttpRepository(localFetchOptions)
    : new SupabaseBookmarkRepository({
        client: options.client,
        accountScope,
      });

  const calendar = new SupabaseCalendarRepository({
    client: options.client,
    accountScope,
  });

  const pushEnabled = options.pushEnabled ?? false;
  const notifications = localAuthorityEnabled
    ? new LocalNotificationHttpRepository(localFetchOptions)
    : new SupabaseNotificationRepository({
        client: options.client,
        accountScope,
        pushEnabled,
      });

  const profile = localAuthorityEnabled
    ? new LocalProfileHttpRepository(localFetchOptions)
    : new SupabaseProfileRepository({
        client: options.client,
        accountScope,
        queryClient,
      });

  const downloads = new SupabaseDownloadRepository({
    client: options.client,
    accountScope,
    downloadsEnabled: options.downloadsEnabled,
  });

  const personal = new SupabasePersonalRepository({
    accountScope,
    profileRepo: profile,
    bookmarkRepo: bookmarks,
    calendarRepo: calendar,
    notificationRepo: notifications,
    downloadRepo: downloads,
    gamificationPort: gamification,
  });

  const studio = localAuthorityEnabled
    ? new LocalStudioHttpRepository(localFetchOptions)
    : new SupabaseStudioRepository({
        client: options.client,
        accountScope,
      });

  const syncTransport: SyncTransport = {
    async execute(record: OutboxRecord, signal: AbortSignal): Promise<SyncTransportResult> {
      if (signal.aborted || record.accountId !== accountScope.getAccountId()) {
        return {
          ok: false,
          error: new AppError({
            code: 'FORBIDDEN',
            messageKey: 'sync.accountMismatch',
            safeMessage: 'Hesap değişikliği nedeniyle senkronizasyon durduruldu.',
            retryable: false,
            causeCode: 'ACCOUNT_OUTBOX_ISOLATED',
          }),
        };
      }

      switch (record.kind) {
        case 'quiz_submit': {
          const submission = record.payload as CanonicalQuizSubmission;
          if (submission.accountId !== record.accountId) {
            return {
              ok: false,
              error: new AppError({
                code: 'FORBIDDEN',
                messageKey: 'error.forbidden',
                safeMessage: 'Farklı hesap sınav gönderimi engellendi.',
                retryable: false,
                causeCode: '42501',
              }),
            };
          }

          const existingReceipt = await assessment.readReceipt(submission.clientAttemptId);
          if (existingReceipt.ok && existingReceipt.data) {
            return { ok: true, receipt: existingReceipt.data };
          }

          const submitRes = await assessment.submitQuiz(submission);
          if (!submitRes.ok) {
            logger.error('sync.quiz_submit.failed', submitRes.error, {
              entityId: record.entityId,
            });
            return { ok: false, error: submitRes.error };
          }
          if (submitRes.data.status === 'VERIFIED') {
            return { ok: true, receipt: submitRes.data.receipt };
          }
          return {
            ok: false,
            error: new AppError({
              code: 'PENDING',
              messageKey: 'quiz.pendingRemote',
              safeMessage: 'Sınav sonucu bekleniyor.',
              retryable: true,
              causeCode: 'attempt_in_progress',
            }),
          };
        }

        case 'note_upsert': {
          const p = record.payload as {
            readonly noteId?: string;
            readonly lessonId: string;
            readonly body: string;
            readonly expectedRevision: number;
          };
          const res = await learning.saveNote({
            noteId: p.noteId,
            lessonId: p.lessonId,
            body: p.body,
            expectedRevision: p.expectedRevision,
            operationId: record.operationId,
            replay: true,
          });
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }

        case 'note_delete': {
          const p = record.payload as {
            readonly noteId: string;
            readonly expectedRevision: number;
          };
          const res = await learning.deleteNote({
            noteId: p.noteId,
            expectedRevision: p.expectedRevision,
            operationId: record.operationId,
            replay: true,
          });
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }

        case 'bookmark_set': {
          const p = record.payload as SetBookmarkInput;
          const res = await personal.setBookmark(p);
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }

        case 'enroll': {
          const p = record.payload as { readonly courseId: string };
          const res = await learning.enroll({
            courseId: p.courseId ?? record.entityId,
            operationId: record.operationId,
          });
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }

        case 'lesson_start': {
          const p = record.payload as { readonly lessonId?: string } | null | undefined;
          const res = await learning.markLessonStarted({
            lessonId: p?.lessonId ?? record.entityId,
            operationId: record.operationId,
          });
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }

        case 'video_position': {
          const p = record.payload as {
            readonly lessonId?: string;
            readonly positionSeconds: number;
          };
          const res = await learning.saveVideoPosition({
            lessonId: p.lessonId ?? record.entityId,
            positionSeconds: p.positionSeconds,
            revision: record.revision,
          });
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }

        case 'plan_upsert': {
          const p = record.payload as SaveStudyPlanInput;
          const res = await personal.saveStudyPlan(p);
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }

        case 'plan_delete': {
          const p = record.payload as { readonly id: string; readonly expectedRevision: number };
          const res = await personal.deleteStudyPlan({
            id: p.id,
            expectedRevision: p.expectedRevision,
            operationId: record.operationId,
          });
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }

        case 'lesson_complete': {
          const res = await learning.completeLesson({
            lessonId: record.entityId,
            operationId: record.operationId,
            replay: true,
          });
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }

        case 'study_minutes': {
          const p = record.payload as { readonly minutes: number };
          const res = await learning.recordStudyMinutes({ minutes: p.minutes,
            operationId: record.operationId, replay: true });
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }
      }
    },
  };

  const performTransition = async (
    nextAccountId: UserId | null,
    generation: number,
    outgoingAccountId: UserId | null,
    outgoingRuntime: ActiveAccountRuntime | null,
  ): Promise<void> => {
    const isCurrent = () => generation === transitionGeneration;
    if (!isCurrent()) return;
    if (outgoingAccountId && outgoingAccountId !== nextAccountId) {
      await downloadManager.pauseAllForAccount(outgoingAccountId);
      if (!isCurrent()) return;
      await cacheEngine.clearUserScope(`user:${outgoingAccountId}`);
      if (!isCurrent()) return;
    }

    if (outgoingRuntime && outgoingRuntime.accountId !== nextAccountId && activeRuntime === outgoingRuntime) {
      outgoingRuntime.syncCoordinator.cancel();
      outgoingRuntime.unregisterCancel();
      activeRuntime = null;
    }

    if (dbManager && dbManager.getActiveAccountId() !== nextAccountId) {
      await dbManager.switchAccount(nextAccountId);
      if (!isCurrent()) return;
    }

    if (nextAccountId !== null) {
      const rt = await ensureAccountRuntime(nextAccountId, generation);
      if (!isCurrent()) return;
      if (rt) {
        await downloadManager.reconcileOnStartup(nextAccountId).catch(() => undefined);
      }
    }
    if (isCurrent()) {
      settledAccountId = nextAccountId;
      accountRuntimeReady = true;
    }
  };

  const transitionAccount = (nextAccountId: UserId | null): Promise<void> => {
    const databaseAlreadySettled = !dbManager || dbManager.getActiveAccountId() === nextAccountId;
    if (accountScope.getAccountId() === nextAccountId && settledAccountId === nextAccountId &&
        accountRuntimeReady && databaseAlreadySettled) {
      return transitionChain;
    }
    if (!accountRuntimeReady && requestedAccountId === nextAccountId) {
      return transitionChain;
    }

    const outgoingRuntime = activeRuntime;
    const outgoingAccountId =
      outgoingRuntime?.accountId ?? dbManager?.getActiveAccountId() ?? settledAccountId ?? accountScope.getAccountId();
    const generation = ++transitionGeneration;
    requestedAccountId = nextAccountId;
    accountRuntimeReady = false;
    dbManager?.invalidatePendingAccountOperations();
    // Invalidate previous-account requests before any cleanup or SQLite operation awaits.
    accountScope.transitionAccount(nextAccountId, queryClient);
    const request = transitionChain
      .catch(() => undefined)
      .then(() => performTransition(nextAccountId, generation, outgoingAccountId, outgoingRuntime));
    transitionChain = request.catch((error: unknown) => {
      if (generation === transitionGeneration && requestedAccountId === nextAccountId) {
        requestedAccountId = undefined;
      }
      throw error;
    });
    return transitionChain;
  };

  const signInWithPassword = async (input: SignInInput): Promise<Result<AuthSession>> => {
    const res = await auth.signInWithPassword(input);
    if (!res.ok) {
      logger.error('auth.signIn.failed', res.error);
      return res;
    }
    await transitionAccount(res.data.user.id);
    logger.info('auth.signIn.succeeded', { accountId: res.data.user.id });
    return res;
  };

  const registerPushToken = async (registration: DeviceTokenRegistration): Promise<Result<void>> => {
    const accountId = accountScope.getAccountId();
    const res = await notifications.registerDeviceToken(registration);
    if (!res.ok) {
      logger.error('notifications.registerToken.failed', res.error);
      return res;
    }
    if (accountId) {
      activePushToken = { accountId, token: registration.token };
    }
    return res;
  };

  const signOutAndCleanup = async (optionsArg?: {
    readonly clearPendingOnConfirm?: boolean;
    readonly pushToken?: string;
  }): Promise<Result<void>> => {
    const currentAccountId = accountScope.getAccountId();
    const tokenToUnregister =
      optionsArg?.pushToken ??
      (activePushToken && activePushToken.accountId === currentAccountId
        ? activePushToken.token
        : null);
    if (pushEnabled && tokenToUnregister) {
      const unregRes = await notifications.unregisterDeviceToken(tokenToUnregister);
      if (!unregRes.ok) {
        logger.warn('notifications.unregisterOnSignOut.failed', {
          causeCode: unregRes.error.causeCode,
        });
      }
      activePushToken = null;
    }

    const signOutRes = await auth.signOut(optionsArg);
    await transitionAccount(null);
    logger.info('auth.signOut.completed', { ok: signOutRes.ok });
    return signOutRes;
  };

  return {
    accountScope,
    queryClient,
    dbManager,
    sandbox,
    cacheEngine,
    packageManager,
    downloadManager,
    storageManager,
    logger,
    auth,
    catalog,
    publicCatalog: localCatalog ?? (isSupabaseConfigured() ? new SharedPublicCatalogRepository() : null),
    learning,
    localLearning: localLearningRepository,
    localCurriculum,
    learningPaths: learningPathRepo,
    quizHistory: localQuizHistory ?? supabaseQuizHistory,
    contentReports: contentReportRepo,
    miniProjects: miniProjectRepo,
    assessment,
    localAssessment,
    assessmentExtras,
    gamification,
    bookmarks,
    calendar,
    notifications,
    profile,
    downloads,
    textDownloadManifest,
    scopedTextPackages,
    personal,
    studio,
    draftPort,
    outboxPort,
    transitionAccount,
    signInWithPassword,
    registerPushToken,
    signOutAndCleanup,
    getActiveLocalStore: () => activeRuntime?.localStore ?? null,
    getActiveOutbox: () => activeRuntime?.outbox ?? null,
    getSyncCoordinator: () => activeRuntime?.syncCoordinator ?? null,
    getLessonCompletionIntent: async (accountId, lessonId) => {
      try {
        const rt = await ensureAccountRuntime(accountId);
        if (!rt || accountScope.getAccountId() !== accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'storage.accountUnavailable', safeMessage: 'Hesap kullanılamıyor.' }));
        const intent = await rt.completionIntents.get(accountId, lessonId);
        if (accountScope.getAccountId() !== accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'storage.accountUnavailable', safeMessage: 'Hesap değişti.' }));
        return ok(intent);
      } catch (error) { return err(error instanceof AppError ? error : new AppError({ code: 'UNKNOWN', messageKey: 'storage.readFailed', safeMessage: 'İşlem durumu okunamadı.' })); }
    },
    syncNow: async (runOptions?: SyncRunOptions) => {
      if (!activeRuntime) {
        return null;
      }
      return activeRuntime.syncCoordinator.syncOnce(runOptions);
    },
    dispose: async () => {
      const current = accountScope.getAccountId();
      if (current) {
        await downloadManager.pauseAllForAccount(current);
        await cacheEngine.clearUserScope(`user:${current}`);
      }
      if (activeRuntime) {
        activeRuntime.syncCoordinator.cancel();
        activeRuntime.unregisterCancel();
        activeRuntime = null;
      }
      accountScope.transitionAccount(null, queryClient);
      queryClient.clear();
      if (dbManager) {
        await dbManager.closeAll();
      }
      publicDbMigrated = false;
      activePushToken = null;
    },
  };
}
