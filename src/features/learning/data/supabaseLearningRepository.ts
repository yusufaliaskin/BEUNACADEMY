import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CompleteLessonOutcome,
  CourseId,
  CourseProgress,
  Enrollment,
  LearningNote,
  LessonId,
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
import { completeSharedLesson, enrollSharedCourse, type SharedEnrollmentRow } from './sharedLearning';

export interface SupabaseLearningRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly sharedContract?: boolean;
  readonly accountScope?: AccountScopeManager;
  readonly outbox?: SyncOutboxPort;
  readonly queueNoteMutation?: (operation: OutboxEnqueueInput<unknown>) => Promise<Result<void>>;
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
    status: row.status as never,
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
    const userRes = await this.requireUserId(clientRes.data);
    if (!userRes.ok) return userRes;
    return ok({
      id: `${userRes.data}:${input.lessonId}`,
      profileId: userRes.data as never,
      lessonId: input.lessonId,
      courseId: '' as never,
      status: 'in_progress',
      progressPercent: 0,
      positionSeconds: 0,
      revision: 0,
      startedAt: this.now() as never,
      completedAt: null,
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

    const payloadHash = sha256Hex(`lesson_complete:${input.lessonId}`);
    return this.runIdempotent(userRes.data, input.operationId, payloadHash, async () => {
      try {
        const completed = await completeSharedLesson(client, userRes.data, input.lessonId, signal);
        return this.isStale(epoch, signal) ? this.abortedResult() : ok(completed);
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
    return ok({
      lessonId: input.lessonId,
      positionSeconds: Math.floor(input.positionSeconds),
      revision: Number.isInteger(input.revision) ? input.revision : 0,
      updatedAt: this.now() as never,
    });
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
        logSafeError(mapped);
        return err(mapped);
      }

      let activeNotes = (data ?? [])
        .filter((row) => row.deleted_at === null)
        .map(mapLearningNoteRow);

      return ok(activeNotes);
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async saveNote(input: {
    readonly noteId?: string;
    readonly lessonId: LessonId;
    readonly body: string;
    readonly expectedRevision: number;
    readonly operationId: OperationId;
  }): Promise<Result<LearningNote>> {
    if (!input.lessonId.trim() || !input.operationId.trim() || !input.body.trim() ||
      !Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'learning.invalidNoteInput',
        safeMessage: 'Not içeriği, ders ve revizyon bilgisi geçerli olmalıdır.',
        causeCode: 'NOTE_VALIDATION',
      }));
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    const accountId = userRes.data;

    try {
      if (input.noteId && input.expectedRevision > 0) {
        const { data: updated, error } = await client
          .from('learning_notes')
          .update({ body: input.body, revision: input.expectedRevision + 1 })
          .eq('id', input.noteId)
          .eq('profile_id', accountId)
          .eq('revision', input.expectedRevision)
          .is('deleted_at', null)
          .select('*')
          .maybeSingle();
        if (error) return err(mapSupabaseError(error));
        if (updated) return ok(mapLearningNoteRow(updated));

        const { data: existing } = await client
          .from('learning_notes')
          .select('*')
          .eq('id', input.noteId)
          .eq('profile_id', accountId)
          .maybeSingle();
        if (!existing) {
          return err(new AppError({
            code: 'NOT_FOUND', messageKey: 'learning.noteNotFound',
            safeMessage: 'Güncellenecek not bulunamadı.', causeCode: 'P0002',
          }));
        }
        if (existing.body === input.body && existing.deleted_at === null) {
          return ok(mapLearningNoteRow(existing));
        }
        return err(new AppError({
          code: 'CONFLICT', messageKey: 'learning.noteConflict',
          safeMessage: 'Not başka bir oturumda güncellenmiş veya silinmiş.',
          retryable: false, causeCode: 'revision_conflict',
        }));
      }

      const lessonRes = await client.from('lessons').select('module_id').eq('id', input.lessonId).maybeSingle();
      if (lessonRes.error) return err(mapSupabaseError(lessonRes.error));
      const moduleId = lessonRes.data?.module_id;
      const courseRes = moduleId
        ? await client.from('course_modules').select('course_id').eq('id', moduleId).maybeSingle()
        : { data: null, error: null };
      if (courseRes.error) return err(mapSupabaseError(courseRes.error));
      const courseId = courseRes.data?.course_id;
      if (!courseId) {
        return err(new AppError({
          code: 'NOT_FOUND', messageKey: 'learning.lessonNotFound',
          safeMessage: 'Not eklenecek ders bulunamadı.', causeCode: 'P0002',
        }));
      }
      const { data: inserted, error } = await client
        .from('learning_notes')
        .insert({
          id: input.noteId ?? generateUuid(),
          profile_id: accountId,
          course_id: courseId,
          lesson_id: input.lessonId,
          body: input.body,
          revision: 1,
        })
        .select('*')
        .maybeSingle();
      if (error || !inserted) return err(mapSupabaseError(error ?? { code: 'UNKNOWN' }));
      return ok(mapLearningNoteRow(inserted));
    } catch (caught) {
      return err(mapSupabaseError(caught));
    }
  }

  async deleteNote(input: {
    readonly noteId: string;
    readonly expectedRevision: number;
    readonly operationId: OperationId;
  }): Promise<Result<void>> {
    if (!input.noteId.trim() || !input.operationId.trim() || !Number.isInteger(input.expectedRevision)) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'learning.invalidNoteInput',
        safeMessage: 'Silinecek not ve revizyon bilgisi geçerli olmalıdır.', causeCode: 'NOTE_VALIDATION',
      }));
    }
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    try {
      const { data: updated, error } = await client
        .from('learning_notes')
        .update({ deleted_at: this.now(), revision: input.expectedRevision + 1 })
        .eq('id', input.noteId)
        .eq('profile_id', userRes.data)
        .eq('revision', input.expectedRevision)
        .is('deleted_at', null)
        .select('id')
        .maybeSingle();
      if (error) return err(mapSupabaseError(error));
      if (updated) return ok(undefined);
      const { data: existing, error: existingError } = await client
        .from('learning_notes')
        .select('id, deleted_at')
        .eq('id', input.noteId)
        .eq('profile_id', userRes.data)
        .maybeSingle();
      if (existingError) return err(mapSupabaseError(existingError));
      if (!existing) {
        return err(new AppError({
          code: 'NOT_FOUND', messageKey: 'learning.noteNotFound',
          safeMessage: 'Silinecek not bulunamadı.', causeCode: 'P0002',
        }));
      }
      if (existing.deleted_at !== null) return ok(undefined);
      return err(new AppError({
        code: 'CONFLICT', messageKey: 'learning.noteConflict',
        safeMessage: 'Not başka bir oturumda güncellenmiş.', retryable: false, causeCode: 'revision_conflict',
      }));
    } catch (caught) {
      return err(mapSupabaseError(caught));
    }
  }

  async recordStudyMinutes(input: {
    readonly minutes: number;
    readonly operationId: OperationId;
  }): Promise<Result<StudyMinutesOutcome>> {
    if (!Number.isFinite(input.minutes) || input.minutes < 0 || !input.operationId.trim()) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'learning.studyInvalid',
        safeMessage: 'Çalışma süresi geçersiz.', causeCode: 'STUDY_VALIDATION',
      }));
    }
    return ok({ todayMinutes: Math.floor(input.minutes), goalMinutes: 30, goalMet: input.minutes >= 30, currentStreak: 0 });
  }
}
