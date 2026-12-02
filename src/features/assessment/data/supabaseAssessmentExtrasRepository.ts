import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CourseId,
  PublicQuestionDto,
  QuestionGradingOutcome,
  QuizAnswerPayload,
  QuizId,
  UserId,
} from '@/contracts/models';
import type { Database, Json } from '@/data/supabase/database.types';
import {
  mapSharedQuestionList,
  mapSharedQuizError,
} from '@/features/assessment/data/supabaseAssessmentRepository';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

export interface PracticeStartDto {
  readonly attemptId: string;
  readonly quizId: QuizId;
  readonly questions: readonly PublicQuestionDto[];
}

export interface PracticeReviewDto {
  readonly attemptId: string;
  readonly status: 'completed';
  readonly score: number;
  readonly maxScore: number;
  readonly percent: number;
  readonly outcomes: readonly QuestionGradingOutcome[];
}

export interface FinalIntroDto {
  readonly id: string;
  readonly courseId: CourseId;
  readonly title: string;
  readonly description: string | null;
  readonly version: number;
  readonly passPercent: number;
  readonly timeLimitSeconds: number | null;
  readonly questionCount: number;
  readonly lastAttempt: { readonly percent: number; readonly passed: boolean; readonly completedAt: string | null } | null;
}

export interface FinalStartDto {
  readonly attemptId: string;
  readonly finalId: string;
  readonly questions: readonly PublicQuestionDto[];
}

export interface FinalResultDto {
  readonly attemptId: string;
  readonly finalId: string;
  readonly courseId: CourseId;
  readonly title: string;
  readonly score: number;
  readonly maxScore: number;
  readonly percent: number;
  readonly passPercent: number;
  readonly passed: boolean;
  readonly completedAt: string | null;
  readonly outcomes: readonly QuestionGradingOutcome[];
}

export interface CourseCompletionDto {
  readonly completed: boolean;
  readonly lessons: number;
  readonly completedLessons: number;
  readonly quizzes: number;
  readonly passedQuizzes: number;
  readonly minQuizPercent: number;
  readonly requiresProjects: boolean;
  readonly projectsRequired: number;
  readonly projectsCompleted: number;
  readonly requiresFinal: boolean;
  readonly finalPassed: boolean;
}

type ExtrasRpcDatabase = { public: {
  Tables: Record<never, never>;
  Views: Record<never, never>;
  Functions: {
    api_practice_start: { Args: { p_quiz: string; p_source_attempt: string; p_client_attempt: string }; Returns: unknown };
    api_practice_submit: { Args: { p_attempt: string; p_answers: Json }; Returns: unknown };
    api_final_intro: { Args: { p_course: string }; Returns: unknown };
    api_final_start: { Args: { p_course: string; p_client_attempt: string }; Returns: unknown };
    api_final_submit: { Args: { p_attempt: string; p_answers: Json }; Returns: unknown };
    api_final_result: { Args: { p_attempt: string }; Returns: unknown };
    api_course_completion: { Args: { p_course: string }; Returns: unknown };
  };
} };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function mapOutcomes(raw: unknown): QuestionGradingOutcome[] {
  const review = Array.isArray(raw) ? raw : [];
  return review
    .map((entry) => asRecord(entry))
    .filter((entry) => typeof entry.questionId === 'string')
    .map((entry) => ({
      questionId: entry.questionId as QuestionGradingOutcome['questionId'],
      correct: entry.isCorrect === true,
      pointsAwarded: num(entry.pointsAwarded),
      maxPoints: num(entry.points),
      explanation: typeof entry.explanation === 'string' ? entry.explanation : null,
    }));
}

function invalid(message: string, causeCode: string): AppError {
  return new AppError({ code: 'UNKNOWN', messageKey: 'quiz.invalidResponse', safeMessage: message, causeCode });
}

export interface SupabaseAssessmentExtrasOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
}

/**
 * Practice, final assessment and completion policy over the 0015 shared RPCs.
 * Practice never touches graded receipts, lesson progress, XP or completion.
 */
export class SupabaseAssessmentExtrasRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;

  constructor(options: SupabaseAssessmentExtrasOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    return this.injectedClient ? ok(this.injectedClient) : getSupabaseClient();
  }

  private async requireUserId(client: SupabaseClient<Database>): Promise<Result<UserId>> {
    const { data, error } = await client.auth.getSession();
    if (error) return err(mapSupabaseError(error));
    const userId = data.session?.user.id;
    if (!userId) {
      return err(new AppError({
        code: 'AUTH_REQUIRED',
        messageKey: 'error.authRequired',
        safeMessage: 'Bu işlem için oturum açmanız gerekiyor.',
        causeCode: '28000',
      }));
    }
    return ok(userId as UserId);
  }

  private rpc(client: SupabaseClient<Database>) {
    return client as unknown as SupabaseClient<ExtrasRpcDatabase>;
  }

  private async guard<T>(run: (client: SupabaseClient<Database>) => Promise<Result<T>>): Promise<Result<T>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    const epoch = this.accountScope.getEpoch();
    const scoped = this.accountScope.getAccountId();
    if (scoped !== null && scoped !== userRes.data) {
      return err(new AppError({
        code: 'FORBIDDEN', messageKey: 'sync.accountMismatch',
        safeMessage: 'Hesap değişikliği nedeniyle işlem durduruldu.', causeCode: 'ACCOUNT_OUTBOX_ISOLATED',
      }));
    }
    try {
      const result = await run(client);
      if (this.accountScope.getEpoch() !== epoch) {
        return err(new AppError({
          code: 'FORBIDDEN', messageKey: 'sync.accountMismatch',
          safeMessage: 'Hesap değişikliği nedeniyle işlem durduruldu.', causeCode: 'ACCOUNT_OUTBOX_ISOLATED',
        }));
      }
      return result;
    } catch (caught) {
      const mapped = mapSharedQuizError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  startPractice(input: {
    readonly quizId: QuizId;
    readonly sourceAttemptId: string;
    readonly clientAttemptId: string;
  }): Promise<Result<PracticeStartDto>> {
    return this.guard(async (client) => {
      const { data, error } = await this.rpc(client).rpc('api_practice_start', {
        p_quiz: input.quizId,
        p_source_attempt: input.sourceAttemptId,
        p_client_attempt: input.clientAttemptId,
      });
      if (error) throw error;
      const obj = asRecord(data);
      const attemptId = str(obj.attemptId);
      if (!attemptId) return err(invalid('Practice denemesi başlatılamadı.', 'INVALID_PRACTICE_START'));
      return ok({
        attemptId,
        quizId: input.quizId,
        questions: mapSharedQuestionList(obj.questions, 1, input.quizId),
      });
    });
  }

  submitPractice(input: {
    readonly attemptId: string;
    readonly answers: Readonly<Record<string, QuizAnswerPayload>>;
  }): Promise<Result<PracticeReviewDto>> {
    return this.guard(async (client) => {
      const { data, error } = await this.rpc(client).rpc('api_practice_submit', {
        p_attempt: input.attemptId,
        p_answers: input.answers as unknown as Json,
      });
      if (error) throw error;
      const obj = asRecord(data);
      return ok({
        attemptId: str(obj.attemptId) ?? input.attemptId,
        status: 'completed' as const,
        score: num(obj.score),
        maxScore: num(obj.maxScore),
        percent: num(obj.percent),
        outcomes: mapOutcomes(obj.review),
      });
    });
  }

  finalIntro(courseId: CourseId): Promise<Result<FinalIntroDto>> {
    return this.guard(async (client) => {
      const { data, error } = await this.rpc(client).rpc('api_final_intro', { p_course: courseId });
      if (error) throw error;
      const obj = asRecord(data);
      const last = asRecord(obj.lastAttempt);
      return ok({
        id: String(obj.id ?? ''),
        courseId,
        title: String(obj.title ?? ''),
        description: str(obj.description),
        version: num(obj.version, 1),
        passPercent: num(obj.passPercent, 70),
        timeLimitSeconds: typeof obj.timeLimitSeconds === 'number' ? obj.timeLimitSeconds : null,
        questionCount: num(obj.questionCount),
        lastAttempt: Object.keys(last).length === 0 ? null : {
          percent: num(last.percent),
          passed: last.passed === true,
          completedAt: str(last.completedAt),
        },
      });
    });
  }

  startFinal(input: { readonly courseId: CourseId; readonly clientAttemptId: string }): Promise<Result<FinalStartDto>> {
    return this.guard(async (client) => {
      const { data, error } = await this.rpc(client).rpc('api_final_start', {
        p_course: input.courseId,
        p_client_attempt: input.clientAttemptId,
      });
      if (error) throw error;
      const obj = asRecord(data);
      const attemptId = str(obj.attemptId);
      if (!attemptId) return err(invalid('Final denemesi başlatılamadı.', 'INVALID_FINAL_START'));
      return ok({
        attemptId,
        finalId: String(obj.finalId ?? ''),
        questions: mapSharedQuestionList(obj.questions, 1, String(obj.finalId ?? '')),
      });
    });
  }

  submitFinal(input: {
    readonly attemptId: string;
    readonly answers: Readonly<Record<string, QuizAnswerPayload>>;
  }): Promise<Result<FinalResultDto>> {
    return this.guard(async (client) => {
      const { data, error } = await this.rpc(client).rpc('api_final_submit', {
        p_attempt: input.attemptId,
        p_answers: input.answers as unknown as Json,
      });
      if (error) throw error;
      return ok(this.mapFinalResult(data, input.attemptId));
    });
  }

  finalResult(attemptId: string): Promise<Result<FinalResultDto>> {
    return this.guard(async (client) => {
      const { data, error } = await this.rpc(client).rpc('api_final_result', { p_attempt: attemptId });
      if (error) throw error;
      return ok(this.mapFinalResult(data, attemptId));
    });
  }

  private mapFinalResult(raw: unknown, fallbackId: string): FinalResultDto {
    const obj = asRecord(raw);
    return {
      attemptId: str(obj.attemptId) ?? fallbackId,
      finalId: String(obj.finalId ?? ''),
      courseId: String(obj.courseId ?? '') as CourseId,
      title: String(obj.title ?? ''),
      score: num(obj.score),
      maxScore: num(obj.maxScore),
      percent: num(obj.percent),
      passPercent: num(obj.passPercent, 70),
      passed: obj.passed === true,
      completedAt: str(obj.completedAt),
      outcomes: mapOutcomes(obj.review),
    };
  }

  courseCompletion(courseId: CourseId): Promise<Result<CourseCompletionDto>> {
    return this.guard(async (client) => {
      const { data, error } = await this.rpc(client).rpc('api_course_completion', { p_course: courseId });
      if (error) throw error;
      const obj = asRecord(data);
      return ok({
        completed: obj.completed === true,
        lessons: num(obj.lessons),
        completedLessons: num(obj.completedLessons),
        quizzes: num(obj.quizzes),
        passedQuizzes: num(obj.passedQuizzes),
        minQuizPercent: num(obj.minQuizPercent),
        requiresProjects: obj.requiresProjects === true,
        projectsRequired: num(obj.projectsRequired),
        projectsCompleted: num(obj.projectsCompleted),
        requiresFinal: obj.requiresFinal === true,
        finalPassed: obj.finalPassed === true,
      });
    });
  }
}
