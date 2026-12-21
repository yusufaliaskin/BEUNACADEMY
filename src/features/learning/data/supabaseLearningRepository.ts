import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CompleteLessonOutcome,
  CourseId,
  Enrollment,
  LessonId,
  LessonProgress,
  OperationId,
  VideoCheckpoint,
} from '@/contracts/models';
import type { LearningRepository } from '@/contracts/repositories';
import type { Database } from '@/data/supabase/database.types';
import { sha256Hex } from '@/features/assessment/domain/canonicalHash';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';
import { completeSharedLesson, enrollSharedCourse, type SharedEnrollmentRow } from './sharedLearning';
import { invalidateLessonCourseContext } from '@/features/courses/data/supabaseCatalogRepository';

export interface SupabaseLearningRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly now?: () => string;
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

function isMissingStartLessonRpc(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown };
  if (candidate.code === 'PGRST202' || candidate.code === '42883') return true;
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  return /api_start_lesson/i.test(message) && /(could not find|does not exist|not exist)/i.test(message);
}

function buildLocalOnlyLessonProgress(
  userId: string,
  lessonId: LessonId,
  now: string,
): LessonProgress {
  return {
    id: `${userId}:${lessonId}`,
    profileId: userId as never,
    lessonId,
    courseId: '' as never,
    status: 'in_progress',
    progressPercent: 0,
    positionSeconds: 0,
    revision: 0,
    startedAt: now as never,
    completedAt: null,
    localOnly: true,
  };
}

export class SupabaseLearningRepository implements LearningRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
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
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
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
        const row = await enrollSharedCourse(client, userRes.data, input.courseId, signal);
        return this.isStale(epoch, signal) ? this.abortedResult() : ok(mapEnrollmentRow(row));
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
    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(clientRes.data);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    // 0050 api_start_lesson persists in_progress + started_at server-side.
    // Fall back to an explicit localOnly marker ONLY when the RPC itself is not yet deployed
    // (`PGRST202` / `42883`); auth, enrollment, permission, and network errors must fail loudly.
    try {
      const { data, error } = await (clientRes.data as unknown as {
        rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
      }).rpc('api_start_lesson', { p_lesson: input.lessonId });
      if (this.isStale(epoch, signal)) return this.abortedResult();

      if (error) {
        if (isMissingStartLessonRpc(error)) {
          return ok(buildLocalOnlyLessonProgress(userRes.data, input.lessonId, this.now()));
        }
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      if (!data || typeof data !== 'object') {
        const invalid = new AppError({
          code: 'UNKNOWN',
          messageKey: 'learning.lessonStartFailed',
          safeMessage: 'Ders başlatma bilgisi alınamadı.',
          retryable: true,
          causeCode: 'INVALID_LESSON_START_RESPONSE',
        });
        logSafeError(invalid);
        return err(invalid);
      }

      const row = data as Record<string, unknown>;
      return ok({
        id: String(row.id ?? `${userRes.data}:${input.lessonId}`),
        profileId: userRes.data as never,
        lessonId: input.lessonId,
        courseId: String(row.courseId ?? '') as never,
        status: (row.status === 'completed' ? 'completed' : 'in_progress') as LessonProgress['status'],
        progressPercent: Number(row.progressPercent ?? 0),
        positionSeconds: Number(row.positionSeconds ?? 0),
        revision: Number(row.revision ?? 1),
        startedAt: (row.startedAt ?? this.now()) as never,
        completedAt: (row.completedAt ?? null) as never,
        localOnly: false,
      });
    } catch (caught) {
      if (isMissingStartLessonRpc(caught)) {
        return ok(buildLocalOnlyLessonProgress(userRes.data, input.lessonId, this.now()));
      }
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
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

    const payloadHash = sha256Hex(`lesson_complete:${input.lessonId}`);
    return this.runIdempotent(userRes.data, input.operationId, payloadHash, async () => {
      try {
        const completed = await completeSharedLesson(client, userRes.data, input.lessonId, signal);
        if (this.isStale(epoch, signal)) return this.abortedResult();
        invalidateLessonCourseContext(input.courseId);
        return ok(completed);
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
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
    if (!input.lessonId.trim() || !Number.isFinite(input.positionSeconds) || input.positionSeconds < 0) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'learning.videoInvalid',
          safeMessage: 'Video konumu geçersiz.',
          causeCode: 'VIDEO_VALIDATION',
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
    try {
      const { data, error } = await client.rpc('api_save_video_position', {
        p_lesson: input.lessonId,
        p_position_seconds: Math.floor(input.positionSeconds),
        p_revision: Number.isInteger(input.revision) ? input.revision : 0,
      });
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (error || !data || typeof data !== 'object' || Array.isArray(data)) {
        const mapped = mapSupabaseError(error ?? { code: 'UNKNOWN' });
        logSafeError(mapped);
        return err(mapped);
      }
      const row = data as Record<string, unknown>;
      return ok({
        lessonId: input.lessonId,
        positionSeconds: typeof row.positionSeconds === 'number' ? row.positionSeconds : Math.floor(input.positionSeconds),
        revision: typeof row.revision === 'number' ? row.revision : 0,
        updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt as never : this.now() as never,
      });
    } catch (caught) {
      if (this.isStale(epoch, signal)) return this.abortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
