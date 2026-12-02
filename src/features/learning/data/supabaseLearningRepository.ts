import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CompleteLessonOutcome,
  CourseId,
  CourseProgress,
  Enrollment,
  LearningNote,
  LessonId,
  LessonDetail,
  LessonProgress,
  OperationId,
  OutboxEnqueueInput,
  StudyMinutesOutcome,
  VideoCheckpoint,
} from '@/contracts/models';
import type { LearningRepository, SyncOutboxPort } from '@/contracts/repositories';
import type { Database, Tables } from '@/data/supabase/database.types';
import { sha256Hex, toCanonicalJson } from '@/features/assessment/domain/canonicalHash';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';
import { DEFAULT_PRIVATE_TTL_MS, type BeunCacheEngine } from '@/storage/cache/beunCacheEngine';
import type { LocalStore } from '@/storage/sqlite/localStore';
import type { LessonCompletionIntent } from '@/storage/sqlite/lessonCompletionIntent';
import { completeSharedLesson, enrollSharedCourse, type SharedEnrollmentRow } from './sharedLearning';

export interface SupabaseLearningRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly sharedContract?: boolean;
  readonly accountScope?: AccountScopeManager;
  readonly outbox?: SyncOutboxPort;
  readonly queueNoteMutation?: (operation: OutboxEnqueueInput<unknown>) => Promise<Result<void>>;
  readonly completionIntent?: {
    get(accountId: string, lessonId: string): Promise<Result<LessonCompletionIntent | null>>;
    enqueue(accountId: string, lessonId: string, operationId: string): Promise<Result<LessonCompletionIntent>>;
  };
  readonly getLocalStore?: () => LocalStore | null;
  readonly cacheEngine?: BeunCacheEngine;
  readonly now?: () => string;
}

function generateUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

function mapEnrollmentRow(row: SharedEnrollmentRow): Enrollment {
  return {
    id: row.id,
    profileId: row.profile_id,
    courseId: row.course_id,
    enrolledAt: row.enrolled_at,
    completedAt: row.completed_at ?? null,
  };
}

function mapVideoCheckpointRow(row: Tables<'lesson_progress'>): VideoCheckpoint {
  return {
    lessonId: row.lesson_id,
    positionSeconds: row.position_seconds,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

function mapLessonProgressRow(row: Tables<'lesson_progress'>): LessonProgress {
  return {
    id: row.id,
    profileId: row.profile_id,
    lessonId: row.lesson_id,
    courseId: row.course_id,
    status: row.status,
    progressPercent: row.progress_percent,
    positionSeconds: row.position_seconds,
    revision: row.revision,
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
  };
}

function mapLearningNoteRow(row: Tables<'learning_notes'>): LearningNote {
  return {
    id: row.id,
    profileId: row.profile_id,
    lessonId: row.lesson_id,
    body: row.body,
    revision: row.revision,
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseCompleteLessonOutcome(raw: unknown): CompleteLessonOutcome | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const cpRaw = obj.courseProgress;
  if (!cpRaw || typeof cpRaw !== 'object' || Array.isArray(cpRaw)) return null;
  const cp = cpRaw as Record<string, unknown>;

  const courseProgress: CourseProgress = {
    id: typeof cp.id === 'string' ? cp.id : '',
    profileId: typeof cp.profileId === 'string' ? cp.profileId : '',
    courseId: typeof cp.courseId === 'string' ? cp.courseId : '',
    percent: typeof cp.percent === 'number' ? cp.percent : 0,
    completedLessons: typeof cp.completedLessons === 'number' ? cp.completedLessons : 0,
    totalLessons: typeof cp.totalLessons === 'number' ? cp.totalLessons : 0,
    completedModules: typeof cp.completedModules === 'number' ? cp.completedModules : 0,
    totalModules: typeof cp.totalModules === 'number' ? cp.totalModules : 0,
    lastLessonId: typeof cp.lastLessonId === 'string' ? cp.lastLessonId : null,
    lastActivityAt: typeof cp.lastActivityAt === 'string' ? cp.lastActivityAt : null,
    completedAt: typeof cp.completedAt === 'string' ? cp.completedAt : null,
  };

  return {
    courseProgress,
    xpAwarded: typeof obj.xpAwarded === 'number' ? obj.xpAwarded : 0,
    courseXpAwarded: typeof obj.courseXpAwarded === 'number' ? obj.courseXpAwarded : 0,
    alreadyCompleted: Boolean(obj.alreadyCompleted),
    currentStreak: typeof obj.currentStreak === 'number' ? obj.currentStreak : 0,
  };
}

/**
 * Supabase-backed LearningRepository implementing idempotent enrollment/completion,
 * monotonic video checkpoints (strictly separate from completion), optimistic-concurrency
 * notes with tombstones and optional offline outbox, and study-minute aggregation.
 */
export class SupabaseLearningRepository implements LearningRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly sharedContract: boolean;
  private readonly accountScope: AccountScopeManager;
  private readonly outbox?: SyncOutboxPort;
  private readonly queueNoteMutation?: SupabaseLearningRepositoryOptions['queueNoteMutation'];
  private readonly completionIntent?: SupabaseLearningRepositoryOptions['completionIntent'];
  private readonly getLocalStore?: () => LocalStore | null;
  private readonly cacheEngine?: BeunCacheEngine;
  private readonly now: () => string;

  private readonly inFlightOps = new Map<
    string,
    { readonly payloadHash: string; readonly promise: Promise<Result<unknown>> }
  >();
  private readonly completedOps = new Map<
    string,
    { readonly payloadHash: string; readonly data: unknown }
  >();
  private readonly latestVideoCheckpoints = new Map<string, VideoCheckpoint>();
  private readonly completionRuns = new Map<string, Promise<Result<CompleteLessonOutcome>>>();

  constructor(options: SupabaseLearningRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.sharedContract = options.sharedContract ?? !options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    this.outbox = options.outbox;
    this.queueNoteMutation = options.queueNoteMutation;
    this.completionIntent = options.completionIntent;
    this.getLocalStore = options.getLocalStore;
    this.cacheEngine = options.cacheEngine;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    if (this.injectedClient) {
      return ok(this.injectedClient);
    }
    return getSupabaseClient();
  }

  private isStale(epoch: number, signal: AbortSignal): boolean {
    return signal.aborted || epoch !== this.accountScope.getEpoch();
  }

  private abortedResult<T>(): Result<T> {
    return err(
      new AppError({
        code: 'NETWORK',
        messageKey: 'error.aborted',
        safeMessage: 'İstek hesap değişikliği nedeniyle iptal edildi.',
        retryable: false,
        causeCode: 'ABORT_ERR',
      }),
    );
  }

  private async requireUserId(client: SupabaseClient<Database>): Promise<Result<string>> {
    const { data, error } = await client.auth.getSession();
    if (error) {
      return err(mapSupabaseError(error));
    }
    const uid = data.session?.user?.id ?? null;
    if (!uid) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Devam etmek için oturum açmanız gerekiyor.',
          retryable: false,
          causeCode: '28000',
        }),
      );
    }
    return ok(uid);
  }

  private async runIdempotent<T>(
    accountId: string,
    operationId: OperationId,
    payloadHash: string,
    fn: () => Promise<Result<T>>,
  ): Promise<Result<T>> {
    const key = `${accountId}::${operationId}`;
    const completed = this.completedOps.get(key);
    if (completed) {
      if (completed.payloadHash !== payloadHash) {
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'learning.operationConflict',
            safeMessage: 'Aynı işlem anahtarı farklı bir veri ile tekrar kullanılamaz.',
            retryable: false,
            causeCode: 'operation_payload_conflict',
          }),
        );
      }
      return ok(completed.data as T);
    }

    const inFlight = this.inFlightOps.get(key);
    if (inFlight) {
      if (inFlight.payloadHash !== payloadHash) {
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'learning.operationConflict',
            safeMessage: 'Aynı işlem anahtarı farklı bir veri ile tekrar kullanılamaz.',
            retryable: false,
            causeCode: 'operation_payload_conflict',
          }),
        );
      }
      return inFlight.promise as Promise<Result<T>>;
    }

    const promise = (async () => {
      const res = await fn();
      if (res.ok) {
        this.completedOps.set(key, { payloadHash, data: res.data });
      }
      return res;
    })().finally(() => {
      this.inFlightOps.delete(key);
    });

    this.inFlightOps.set(key, { payloadHash, promise });
    return promise;
  }

  async enroll(input: {
    readonly courseId: CourseId;
    readonly operationId: OperationId;
  }): Promise<Result<Enrollment>> {
    if (!input.courseId.trim() || !input.operationId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'learning.enrollInvalid',
          safeMessage: 'Kayıt için kurs ve işlem kimliği gereklidir.',
          causeCode: 'ENROLL_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const payloadHash = sha256Hex(`enroll:${input.courseId}`);
    return this.runIdempotent(userRes.data, input.operationId, payloadHash, async () => {
      try {
        if (this.sharedContract) {
          const row = await enrollSharedCourse(client, userRes.data, input.courseId, signal);
          return this.isStale(epoch, signal) ? this.abortedResult() : ok(mapEnrollmentRow(row));
        }
        const { data, error } = await client.rpc('enroll_in_course_v2', {
          p_course_id: input.courseId,
          p_operation_id: input.operationId,
        });
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (error || !data) {
          const mapped = mapSupabaseError(error ?? { code: 'P0002' });
          logSafeError(mapped);
          return err(mapped);
        }
        return ok(mapEnrollmentRow(data));
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      }
    });
  }

  async markLessonStarted(input: {
    readonly lessonId: LessonId;
    readonly operationId: OperationId;
  }): Promise<Result<LessonProgress>> {
    if (!input.lessonId.trim() || !input.operationId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'learning.lessonStartInvalid',
          safeMessage: 'Ders ve işlem kimliği gereklidir.',
          causeCode: 'LESSON_START_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const payloadHash = sha256Hex(`lesson_start:${input.lessonId}`);
    return this.runIdempotent(userRes.data, input.operationId, payloadHash, async () => {
      try {
        const { data, error } = await client.rpc('mark_lesson_started_v2', {
          p_lesson_id: input.lessonId,
          p_operation_id: input.operationId,
        });
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (error || !data) {
          const mapped = mapSupabaseError(error ?? { code: 'P0002' });
          logSafeError(mapped);
          return err(mapped);
        }
        return ok(mapLessonProgressRow(data));
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      }
    });
  }

  async completeLesson(input: {
    readonly lessonId: LessonId;
    readonly operationId: OperationId;
    readonly courseId?: CourseId;
    readonly replay?: boolean;
  }): Promise<Result<CompleteLessonOutcome>> {
    if (input.replay) return this.completeLessonOnce(input);
    const key = JSON.stringify([this.accountScope.getAccountId(), input.lessonId]);
    const pending = this.completionRuns.get(key);
    if (pending) return pending;
    const run = this.completeLessonOnce(input);
    this.completionRuns.set(key, run);
    try { return await run; } finally { this.completionRuns.delete(key); }
  }

  private async completeLessonOnce(input: {
    readonly lessonId: LessonId;
    readonly operationId: OperationId;
    readonly courseId?: CourseId;
    readonly replay?: boolean;
  }): Promise<Result<CompleteLessonOutcome>> {
    if (!input.lessonId.trim() || !input.operationId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'learning.lessonCompleteInvalid',
          safeMessage: 'Ders tamamlama için geçerli kimlik gereklidir.',
          causeCode: 'LESSON_COMPLETE_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const intentError = (intent: LessonCompletionIntent) => err(new AppError({
      code: intent.status === 'CONFLICT' ? 'CONFLICT' : intent.status === 'TERMINAL' ? (intent.lastErrorCode ?? 'UNKNOWN') : 'PENDING',
      messageKey: 'learning.completionPending',
      safeMessage: intent.status === 'CONFLICT' || intent.status === 'TERMINAL'
        ? 'Ders tamamlanması senkronize edilemedi. Bağlantıyı ve erişiminizi kontrol edin.'
        : 'Ders tamamlama işlemi senkronizasyon bekliyor.',
      causeCode: intent.status === 'CONFLICT' || intent.status === 'TERMINAL' ? 'COMPLETION_SYNC_FAILED' : 'COMPLETION_PENDING',
    }));
    let failedIntent = false;
    if (!input.replay && this.completionIntent) {
      const prior = await this.completionIntent.get(userRes.data, input.lessonId);
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (!prior.ok) return prior;
      if (prior.data?.status === 'CONFLICT' || prior.data?.status === 'TERMINAL') failedIntent = true;
      else if (prior.data) return intentError(prior.data);
    }
    const queueOnNetwork = async (error: AppError): Promise<Result<CompleteLessonOutcome>> => {
      if (error.code !== 'NETWORK' || input.replay || failedIntent || !this.completionIntent) return err(error);
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (!input.courseId || !this.cacheEngine) return err(error);
      const cached = await this.cacheEngine.getCached<LessonDetail>(`user:${userRes.data}`, `catalog:lesson:${input.courseId}:${input.lessonId}`);
      if (this.isStale(epoch, signal)) return this.abortedResult();
      const detail = cached?.data;
      if (!detail || detail.course.id !== input.courseId || detail.lesson.id !== input.lessonId ||
          detail.enrollment?.profileId !== userRes.data || detail.enrollment.courseId !== input.courseId ||
          detail.lesson.completionRule !== 'view' || !['reading', 'practice'].includes(detail.lesson.type)) return err(error);
      const queued = await this.completionIntent.enqueue(userRes.data, input.lessonId, input.operationId);
      if (this.isStale(epoch, signal)) return this.abortedResult();
      return queued.ok ? intentError(queued.data) : queued;
    };

    const payloadHash = sha256Hex(`lesson_complete:${input.lessonId}`);
    return this.runIdempotent(userRes.data, input.operationId, payloadHash, async () => {
      try {
        if (this.sharedContract) {
          const completed = await completeSharedLesson(client, userRes.data, input.lessonId, signal);
          return this.isStale(epoch, signal) ? this.abortedResult() : ok(completed);
        }
        const { data, error } = await client.rpc('complete_lesson_v2', {
          p_lesson_id: input.lessonId,
          p_operation_id: input.operationId,
        });
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (error) {
          const mapped = mapSupabaseError(error);
          logSafeError(mapped);
          return queueOnNetwork(mapped);
        }
        const parsed = parseCompleteLessonOutcome(data);
        if (!parsed) {
          return err(
            new AppError({
              code: 'UNKNOWN',
              messageKey: 'learning.invalidCompleteResponse',
              safeMessage: 'Ders tamamlama yanıtı doğrulanamadı.',
              causeCode: 'INVALID_COMPLETE_RESPONSE',
            }),
          );
        }
        return ok(parsed);
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return queueOnNetwork(mapped);
      }
    });
  }

  /**
   * Saves playback checkpoint via `save_video_position_v2` (strictly separate from completion).
   * Enforces monotonic `revision` ordering so late/stale responses never overwrite newer state.
   */
  async saveVideoPosition(input: {
    readonly lessonId: LessonId;
    readonly positionSeconds: number;
    readonly revision: number;
  }): Promise<Result<VideoCheckpoint>> {
    if (
      !input.lessonId.trim() ||
      !Number.isFinite(input.positionSeconds) ||
      input.positionSeconds < 0 ||
      !Number.isInteger(input.revision) ||
      input.revision < 1
    ) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'learning.invalidVideoPosition',
          safeMessage: 'Geçersiz video konumu veya revizyon numarası.',
          causeCode: 'invalid_video_position',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const cacheKey = `${userRes.data}::${input.lessonId}`;
    const existing = this.latestVideoCheckpoints.get(cacheKey);
    if (existing && input.revision <= existing.revision) {
      return ok(existing);
    }

    try {
      const { data, error } = await client.rpc('save_video_position_v2', {
        p_lesson_id: input.lessonId,
        p_position_seconds: Math.trunc(input.positionSeconds),
        p_revision: input.revision,
        p_last_position_json: null,
      });

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (error || !data) {
        const mapped = mapSupabaseError(error ?? { code: 'UNKNOWN' });
        logSafeError(mapped);
        return err(mapped);
      }

      const checkpoint = mapVideoCheckpointRow(data);
      const currentLatest = this.latestVideoCheckpoints.get(cacheKey);
      if (currentLatest && checkpoint.revision < currentLatest.revision) {
        // Ignore stale out-of-order response
        return ok(currentLatest);
      }

      this.latestVideoCheckpoints.set(cacheKey, checkpoint);
      return ok(checkpoint);
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async listNotes(lessonId: LessonId): Promise<Result<readonly LearningNote[]>> {
    if (!lessonId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'learning.lessonIdRequired',
          safeMessage: 'Ders kimliği gereklidir.',
          causeCode: 'LESSON_ID_EMPTY',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const accountId = userRes.data;

    const readLocalNotesFallback = async (): Promise<Result<readonly LearningNote[]> | null> => {
      const store = this.getLocalStore?.();
      if (!store) return null;
      const localNotes = await store.listNotesLocal(lessonId, false);
      return ok(localNotes.filter((n) => n.profileId === accountId));
    };

    try {
      const { data, error } = await client
        .from('learning_notes')
        .select('*')
        .eq('profile_id', accountId)
        .eq('lesson_id', lessonId)
        .is('deleted_at', null)
        .order('updated_at', { ascending: false });

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        if (mapped.code === 'NETWORK') {
          const fallback = await readLocalNotesFallback();
          if (fallback) return fallback;
        }
        logSafeError(mapped);
        return err(mapped);
      }

      let activeNotes = (data ?? [])
        .filter((row) => row.deleted_at === null)
        .map(mapLearningNoteRow);

      // Preserve pending local revisions and tombstones when the network returns.
      const store = this.getLocalStore?.();
      if (store) {
        activeNotes = [...await store.mergeServerNotes(lessonId, activeNotes)];
      }
      if (this.cacheEngine) {
        await this.cacheEngine
          .setCached({
            cacheKey: `learning:notes:${lessonId}`,
            userScope: `user:${accountId}`,
            entityId: lessonId,
            data: activeNotes,
            ttlMs: DEFAULT_PRIVATE_TTL_MS,
          })
          .catch(() => undefined);
      }

      return ok(activeNotes);
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      if (mapped.code === 'NETWORK') {
        const fallback = await readLocalNotesFallback();
        if (fallback) return fallback;
      }
      logSafeError(mapped);
      return err(mapped);
    }
  }

  private async enqueueOfflineNote(operation: OutboxEnqueueInput<unknown>): Promise<Result<unknown>> {
    if (this.queueNoteMutation) return this.queueNoteMutation(operation);
    if (this.outbox) return this.outbox.enqueue(operation);
    return err(new AppError({ code: 'UNKNOWN', messageKey: 'storage.unavailable', safeMessage: 'Not cihazda saklanamadı.' }));
  }

  async saveNote(input: {
    readonly noteId?: string;
    readonly lessonId: LessonId;
    readonly body: string;
    readonly expectedRevision: number;
    readonly operationId: OperationId;
    readonly replay?: boolean;
  }): Promise<Result<LearningNote>> {
    if (
      !input.lessonId.trim() ||
      !input.operationId.trim() ||
      !input.body.trim() ||
      !Number.isInteger(input.expectedRevision) ||
      input.expectedRevision < 0
    ) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'learning.invalidNoteInput',
          safeMessage: 'Not içeriği, ders ve revizyon bilgisi geçerli olmalıdır.',
          causeCode: 'NOTE_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const accountId = userRes.data;
    const nextRevision = input.expectedRevision + 1;
    const entityId = input.noteId ?? generateUuid();
    const payloadHash = sha256Hex(
      toCanonicalJson({
        noteId: entityId,
        lessonId: input.lessonId,
        body: input.body,
        expectedRevision: input.expectedRevision,
      }),
    );

    try {
      if (input.noteId && input.expectedRevision > 0) {
        const { data: updated, error: updateErr } = await client
          .from('learning_notes')
          .update({
            body: input.body,
            revision: nextRevision,
            operation_id: input.operationId,
          })
          .eq('id', input.noteId)
          .eq('profile_id', accountId)
          .eq('revision', input.expectedRevision)
          .is('deleted_at', null)
          .select('*')
          .maybeSingle();

        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (updateErr) {
          const mapped = mapSupabaseError(updateErr);
          if (mapped.code === 'NETWORK' && this.outbox && !input.replay) {
            const queued = await this.enqueueOfflineNote({
              operationId: input.operationId,
              accountId,
              entityId: input.noteId,
              kind: 'note_upsert',
              payload: {
                noteId: input.noteId,
                lessonId: input.lessonId,
                body: input.body,
                expectedRevision: input.expectedRevision,
              },
              payloadHash,
              revision: nextRevision,
            });
            if (!queued.ok) return err(queued.error);
            return err(
              new AppError({
                code: 'PENDING',
                messageKey: 'learning.noteQueuedOffline',
                safeMessage: 'Not cihazda saklandı, bağlantı kurulunca senkronize edilecek.',
                retryable: true,
                causeCode: 'OFFLINE_QUEUED',
              }),
            );
          }
          logSafeError(mapped);
          return err(mapped);
        }

        if (updated) {
          return ok(mapLearningNoteRow(updated));
        }

        // Check existing row to distinguish idempotent replay vs revision CONFLICT vs NOT_FOUND
        const { data: existingRow } = await client
          .from('learning_notes')
          .select('*')
          .eq('id', input.noteId)
          .eq('profile_id', accountId)
          .maybeSingle();

        if (!existingRow) {
          return err(
            new AppError({
              code: 'NOT_FOUND',
              messageKey: 'learning.noteNotFound',
              safeMessage: 'Güncellenecek not bulunamadı.',
              causeCode: 'P0002',
            }),
          );
        }

        if (
          existingRow.operation_id === input.operationId &&
          existingRow.body === input.body &&
          existingRow.deleted_at === null
        ) {
          return ok(mapLearningNoteRow(existingRow));
        }

        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'learning.noteConflict',
            safeMessage: 'Not başka bir oturumda güncellenmiş veya silinmiş.',
            retryable: false,
            causeCode: 'revision_conflict',
          }),
        );
      }

      // Create new note with idempotent operation_id check
      const { data: existingOp } = await client
        .from('learning_notes')
        .select('*')
        .eq('profile_id', accountId)
        .eq('operation_id', input.operationId)
        .maybeSingle();

      if (existingOp) {
        if (existingOp.body === input.body && existingOp.lesson_id === input.lessonId) {
          return ok(mapLearningNoteRow(existingOp));
        }
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'learning.noteConflict',
            safeMessage: 'Aynı işlem anahtarıyla farklı not oluşturulamaz.',
            causeCode: 'operation_payload_conflict',
          }),
        );
      }

      const { data: inserted, error: insertErr } = await client
        .from('learning_notes')
        .insert({
          id: entityId,
          profile_id: accountId,
          lesson_id: input.lessonId,
          body: input.body,
          revision: 1,
          operation_id: input.operationId,
        })
        .select('*')
        .maybeSingle();

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (insertErr || !inserted) {
        const mapped = mapSupabaseError(insertErr ?? { code: 'UNKNOWN' });
        if (mapped.code === 'NETWORK' && this.outbox && !input.replay) {
          const queued = await this.enqueueOfflineNote({
            operationId: input.operationId,
            accountId,
            entityId,
            kind: 'note_upsert',
            payload: {
              noteId: entityId,
              lessonId: input.lessonId,
              body: input.body,
              expectedRevision: 0,
            },
            payloadHash,
            revision: 1,
          });
          if (!queued.ok) return err(queued.error);
          return err(
            new AppError({
              code: 'PENDING',
              messageKey: 'learning.noteQueuedOffline',
              safeMessage: 'Not cihazda saklandı, bağlantı kurulunca senkronize edilecek.',
              retryable: true,
              causeCode: 'OFFLINE_QUEUED',
            }),
          );
        }
        logSafeError(mapped);
        return err(mapped);
      }

      return ok(mapLearningNoteRow(inserted));
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      if (mapped.code === 'NETWORK' && this.outbox && !input.replay) {
        const queued = await this.enqueueOfflineNote({
          operationId: input.operationId,
          accountId,
          entityId,
          kind: 'note_upsert',
          payload: {
            noteId: entityId,
            lessonId: input.lessonId,
            body: input.body,
            expectedRevision: input.expectedRevision,
          },
          payloadHash,
          revision: nextRevision,
        });
        if (!queued.ok) return err(queued.error);
        return err(
          new AppError({
            code: 'PENDING',
            messageKey: 'learning.noteQueuedOffline',
            safeMessage: 'Not cihazda saklandı, bağlantı kurulunca senkronize edilecek.',
            retryable: true,
            causeCode: 'OFFLINE_QUEUED',
          }),
        );
      }
      logSafeError(mapped);
      return err(mapped);
    }
  }

  /** Soft-deletes a note using a `deleted_at` tombstone + optimistic revision check. */
  async deleteNote(input: {
    readonly noteId: string;
    readonly expectedRevision: number;
    readonly operationId: OperationId;
    readonly replay?: boolean;
  }): Promise<Result<void>> {
    if (
      !input.noteId.trim() ||
      !input.operationId.trim() ||
      !Number.isInteger(input.expectedRevision) ||
      input.expectedRevision < 0
    ) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'learning.invalidDeleteNote',
          safeMessage: 'Silme işlemi için geçerli not ve revizyon bilgisi gereklidir.',
          causeCode: 'NOTE_DELETE_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const accountId = userRes.data;
    const nextRevision = input.expectedRevision + 1;
    const payloadHash = sha256Hex(
      toCanonicalJson({
        noteId: input.noteId,
        expectedRevision: input.expectedRevision,
        tombstone: true,
      }),
    );

    const enqueueDeleteOffline = async () => {
      if (!this.outbox || input.replay) return null;
      const queued = await this.enqueueOfflineNote({
        operationId: input.operationId,
        accountId,
        entityId: input.noteId,
        kind: 'note_delete',
        payload: {
          noteId: input.noteId,
          expectedRevision: input.expectedRevision,
        },
        payloadHash,
        revision: nextRevision,
      });
      if (!queued.ok) return err(queued.error);
      return err(
        new AppError({
          code: 'PENDING',
          messageKey: 'learning.noteDeleteQueuedOffline',
          safeMessage: 'Silme işlemi cihazda kuyruğa alındı.',
          retryable: true,
          causeCode: 'OFFLINE_QUEUED',
        }),
      );
    };

    try {
      const { data: updated, error } = await client
        .from('learning_notes')
        .update({
          deleted_at: this.now(),
          revision: nextRevision,
          operation_id: input.operationId,
        })
        .eq('id', input.noteId)
        .eq('profile_id', accountId)
        .eq('revision', input.expectedRevision)
        .is('deleted_at', null)
        .select('*')
        .maybeSingle();

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        if (mapped.code === 'NETWORK') {
          const queued = await enqueueDeleteOffline();
          if (queued) return queued;
        }
        logSafeError(mapped);
        return err(mapped);
      }

      if (updated) {
        return ok(undefined);
      }

      const { data: existingRow } = await client
        .from('learning_notes')
        .select('*')
        .eq('id', input.noteId)
        .eq('profile_id', accountId)
        .maybeSingle();

      if (!existingRow) {
        return err(
          new AppError({
            code: 'NOT_FOUND',
            messageKey: 'learning.noteNotFound',
            safeMessage: 'Silinecek not bulunamadı.',
            causeCode: 'P0002',
          }),
        );
      }

      if (existingRow.deleted_at !== null && existingRow.operation_id === input.operationId) {
        return ok(undefined);
      }

      return err(
        new AppError({
          code: 'CONFLICT',
          messageKey: 'learning.noteConflict',
          safeMessage: 'Not başka bir oturumda değiştirilmiş.',
          retryable: false,
          causeCode: 'revision_conflict',
        }),
      );
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      if (mapped.code === 'NETWORK') {
        const queued = await enqueueDeleteOffline();
        if (queued) return queued;
      }
      logSafeError(mapped);
      return err(mapped);
    }
  }

  /**
   * Queries authoritative study-minute progress & streak from server views/RPCs.
   * Clamps reported minutes to [1, 60] and optionally queues durable outbox sync.
   */
  async recordStudyMinutes(input: {
    readonly minutes: number;
    readonly operationId: OperationId;
    readonly replay?: boolean;
  }): Promise<Result<StudyMinutesOutcome>> {
    if (!input.operationId.trim() || !Number.isFinite(input.minutes) || input.minutes <= 0) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'learning.invalidStudyMinutes',
          safeMessage: 'Çalışma süresi 1 ile 60 dakika arasında olmalıdır.',
          causeCode: 'STUDY_MINUTES_VALIDATION',
        }),
      );
    }

    const clampedMinutes = Math.min(60, Math.max(1, Math.round(input.minutes)));
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const accountId = userRes.data;
    const payloadHash = sha256Hex(`study_minutes:${clampedMinutes}:${input.operationId}`);

    return this.runIdempotent(accountId, input.operationId, payloadHash, async () => {
      try {
        if (this.outbox && !input.replay) {
          const queued = await this.outbox.enqueue({
            operationId: input.operationId,
            accountId,
            entityId: accountId,
            kind: 'study_minutes',
            payload: { minutes: clampedMinutes },
            payloadHash,
            revision: 1,
          });
          if (!queued.ok) return err(queued.error);
        }

        const { data, error } = await client.rpc('record_study_minutes_v2', {
          p_minutes: clampedMinutes,
          p_operation_id: input.operationId,
        });
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (error) {
          const mapped = mapSupabaseError(error);
          if (mapped.code === 'NOT_FOUND' || mapped.causeCode === 'PGRST202' || mapped.causeCode === '42883') {
            return err(new AppError({ code: 'PENDING', messageKey: 'sync.studyMinutesUnavailable',
              safeMessage: 'Çalışma süresi güvenli senkronizasyonu bekliyor.', retryable: true,
              causeCode: 'STUDY_MINUTES_SYNC_UNAVAILABLE' }));
          }
          return err(mapped);
        }
        if (!data || typeof data !== 'object' || Array.isArray(data) ||
            typeof data.today_minutes !== 'number' || typeof data.goal_minutes !== 'number' ||
            typeof data.goal_met !== 'boolean' || typeof data.streak !== 'number') {
          return err(new AppError({ code: 'UNKNOWN', messageKey: 'learning.invalidStudyReceipt',
            safeMessage: 'Çalışma süresi sunucu yanıtı doğrulanamadı.', retryable: true }));
        }
        return ok({ todayMinutes: data.today_minutes, goalMinutes: data.goal_minutes,
          goalMet: data.goal_met, currentStreak: data.streak });
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      }
    });
  }
}
