import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CourseId,
  FinalAssessmentDetailDto,
  FinalAssessmentSummaryDto,
  FinalAttemptReceiptDto,
  FinalAttemptSummaryDto,
  PublicQuestionDto,
  QuestionGradingOutcome,
  QuizAnswerPayload,
  QuizId,
  Sha256Hex,
  UserId,
} from '@/contracts/models';
import type { Database, Json } from '@/data/supabase/database.types';
import {
  mapSharedQuestionList,
  mapSharedQuizError,
  toSharedQuizResponses,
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
    api_final_detail: { Args: { p_course: string }; Returns: unknown };
    api_final_receipt_by_client: { Args: { p_course: string; p_client_attempt: string }; Returns: unknown };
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
        p_answers: toSharedQuizResponses(input.answers) as unknown as Json,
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
        p_answers: toSharedQuizResponses(input.answers) as unknown as Json,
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

  finalDetail(courseId: CourseId): Promise<Result<FinalAssessmentDetailDto>> {
    return this.guard(async (client) => {
      const { data, error } = await this.rpc(client).rpc('api_final_detail', { p_course: courseId });
      if (error) {
        const message = String((error as { message?: unknown }).message ?? '');
        if (message.includes('FINAL_NOT_FOUND')) {
          return err(new AppError({
            code: 'NOT_FOUND', messageKey: 'final.notFound',
            safeMessage: 'Bu kurs için final değerlendirmesi bulunmuyor.', causeCode: 'FINAL_NOT_FOUND',
          }));
        }
        throw error;
      }
      const obj = asRecord(data);
      const summary: FinalAssessmentSummaryDto = {
        id: String(obj.id ?? ''),
        courseId,
        title: String(obj.title ?? ''),
        description: str(obj.description),
        version: num(obj.version, 1),
        questionCount: num(obj.questionCount),
        timeLimitSeconds: typeof obj.timeLimitSeconds === 'number' ? obj.timeLimitSeconds : null,
        passPercent: num(obj.passPercent, 70),
      };
      return ok({
        final: summary,
        questions: mapSharedQuestionList(obj.questions, summary.version, summary.id),
      });
    });
  }

  finalReceiptByClient(input: {
    readonly courseId: CourseId;
    readonly clientAttemptId: string;
    readonly userId: UserId;
    readonly requestHash: Sha256Hex;
  }): Promise<Result<FinalAttemptReceiptDto | null>> {
    return this.guard(async (client) => {
      const { data, error } = await this.rpc(client).rpc('api_final_receipt_by_client', {
        p_course: input.courseId,
        p_client_attempt: input.clientAttemptId,
      });
      if (error) throw error;
      if (data === null || data === undefined) return ok(null);
      const envelope = asRecord(data);
      const result = asRecord(envelope.result);
      return ok({
        attemptId: str(result.attemptId) ?? str(envelope.attemptId) ?? '',
        clientAttemptId: input.clientAttemptId as FinalAttemptReceiptDto['clientAttemptId'],
        finalId: String(result.finalId ?? envelope.finalId ?? ''),
        finalVersion: num(envelope.version, 1),
        accountId: input.userId,
        requestHash: input.requestHash,
        score: num(result.score),
        maxScore: num(result.maxScore),
        percent: num(result.percent),
        passPercent: num(result.passPercent, 70),
        passed: result.passed === true,
        verifiedAt: str(result.completedAt) ?? new Date().toISOString(),
        outcomes: mapOutcomes(result.review),
      });
    });
  }

  completionSummary(courseId: CourseId): Promise<Result<{
    courseId: string; courseTitle: string; courseSlug: string; completed: boolean;
    completedAt: string | null; percent: number; lessonsCompleted: number; lessonsTotal: number;
    quizzesPassed: number; quizzesTotal: number; projectsCompleted: number; projectsTotal: number;
    final: { id: string; title: string; passPercent: number; percent: number | null; passed: boolean } | null;
    finalRequired: boolean;
    requirements: readonly { key: string; label: string; done: boolean; detail: string | null }[];
    nextCourse: { id: string; slug: string; title: string } | null;
  }>> {
    return this.guard(async (client) => {
      const stateRes = await this.rpc(client).rpc('api_course_completion', { p_course: courseId });
      if (stateRes.error) throw stateRes.error;
      const state = asRecord(stateRes.data);
      const { data: course } = await client.from('courses').select('id, title, slug')
        .eq('id', courseId).maybeSingle();
      const loose = client as unknown as {
        from(table: string): {
          select(columns: string): {
            eq(column: string, value: unknown): {
              maybeSingle(): Promise<{ data: Record<string, unknown> | null; error: unknown }>;
            };
          };
        };
      };
      const enrollment = (await loose.from('enrollments').select('completed_at').eq('course_id', courseId).maybeSingle()).data;
      const progress = (await loose.from('course_progress').select('percent, completed_at').eq('course_id', courseId).maybeSingle()).data;
      const finals = (await loose.from('course_finals').select('id, title, pass_percent').eq('course_id', courseId).maybeSingle()).data;
      const attempts = (await (client as unknown as {
        from(table: string): {
          select(columns: string): {
            eq(column: string, value: unknown): {
              order(column: string, options?: { ascending?: boolean }): {
                limit(count: number): { maybeSingle(): Promise<{ data: Record<string, unknown> | null; error: unknown }> };
              };
            };
          };
        };
      }).from('final_attempts').select('percent, passed, completed_at')
        .eq('course_id', courseId).order('completed_at', { ascending: false }).limit(1).maybeSingle()).data;

      const lessonsTotal = num(state.lessons);
      const lessonsCompleted = num(state.completedLessons);
      const quizzesTotal = num(state.quizzes);
      const quizzesPassed = num(state.passedQuizzes);
      const projectsTotal = num(state.projectsRequired);
      const projectsCompleted = num(state.projectsCompleted);
      const finalRequired = state.requiresFinal === true;
      const finalPassed = state.finalPassed === true;
      const completed = state.completed === true;

      const requirements: { key: string; label: string; done: boolean; detail: string | null }[] = [
        { key: 'lessons', label: 'Dersler', done: lessonsTotal === 0 || lessonsCompleted >= lessonsTotal,
          detail: `${lessonsCompleted} / ${lessonsTotal}` },
        { key: 'quizzes', label: 'Sınavlar', done: quizzesTotal === 0 || quizzesPassed >= quizzesTotal,
          detail: `${quizzesPassed} / ${quizzesTotal}` },
      ];
      if (state.requiresProjects === true) {
        requirements.push({ key: 'projects', label: 'Mini projeler', done: projectsTotal > 0 && projectsCompleted >= projectsTotal,
          detail: `${projectsCompleted} / ${projectsTotal}` });
      }
      if (finalRequired) {
        requirements.push({ key: 'final', label: 'Final sınavı', done: finalPassed, detail: finalPassed ? 'Geçti' : 'Bekliyor' });
      }

      const nextCourse = await this.resolveNextCourseInPath(client, courseId);

      return ok({
        courseId,
        courseTitle: course?.title ?? '',
        courseSlug: course?.slug ?? '',
        completed,
        completedAt: (progress && typeof progress.completed_at === 'string' ? progress.completed_at : null)
          ?? (enrollment && typeof enrollment.completed_at === 'string' ? enrollment.completed_at : null),
        percent: progress && typeof progress.percent === 'number' ? progress.percent : 0,
        lessonsCompleted, lessonsTotal,
        quizzesPassed, quizzesTotal,
        projectsCompleted, projectsTotal,
        final: finals ? {
          id: String(finals.id), title: String(finals.title), passPercent: num(finals.pass_percent, 70),
          percent: attempts && typeof attempts.percent === 'number' ? attempts.percent : null,
          passed: finalPassed,
        } : null,
        finalRequired,
        requirements,
        nextCourse,
      });
    });
  }

  /**
   * Resolves the next published course in the same learning path.
   * Returns null when the course is not in a path, when it is the last
   * course, or when the next course is unpublished.
   */
  private async resolveNextCourseInPath(
    client: SupabaseClient<Database>,
    courseId: CourseId,
  ): Promise<{ id: string; slug: string; title: string } | null> {
    try {
      const loose = client as unknown as {
        from(table: string): {
          select(columns: string): {
            eq(column: string, value: unknown): PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>;
          };
        };
      };
      const links = await loose.from('learning_path_courses').select('path_id, course_id, position').eq('course_id', courseId);
      if (links.error || !Array.isArray(links.data) || links.data.length === 0) return null;

      const pathId = String(links.data[0]!.path_id);
      const currentPosition = num(links.data[0]!.position, 0);

      const siblings = await loose.from('learning_path_courses').select('course_id, position').eq('path_id', pathId);
      if (siblings.error || !Array.isArray(siblings.data)) return null;

      const next = siblings.data
        .filter((row) => num(row.position, 0) > currentPosition)
        .sort((a, b) => num(a.position, 0) - num(b.position, 0))[0];
      if (!next) return null;

      const nextId = String(next.course_id);
      const course = await client.from('courses').select('id, slug, title, published')
        .eq('id', nextId).maybeSingle();
      if (course.error || !course.data || course.data.published !== true) return null;

      return {
        id: String(course.data.id),
        slug: String(course.data.slug ?? ''),
        title: String(course.data.title ?? ''),
      };
    } catch {
      return null;
    }
  }

  finalReceiptByAttempt(input: {
    readonly attemptId: string;
    readonly userId: UserId;
    readonly requestHash: Sha256Hex;
  }): Promise<Result<FinalAttemptReceiptDto | null>> {
    return this.guard(async (client) => {
      const { data: attempt, error } = await client.from('final_attempts')
        .select('client_attempt_id,course_id').eq('id', input.attemptId).maybeSingle();
      if (error) throw error;
      if (!attempt) return ok(null);
      return this.finalReceiptByClient({
        courseId: String(attempt.course_id) as CourseId,
        clientAttemptId: String(attempt.client_attempt_id),
        userId: input.userId,
        requestHash: input.requestHash,
      });
    });
  }

  myFinalAttempts(courseId?: CourseId): Promise<Result<readonly FinalAttemptSummaryDto[]>> {
    return this.guard(async (client) => {
      let query = client.from('final_attempts').select('*');
      if (courseId) query = query.eq('course_id', courseId);
      const { data, error } = await query.order('completed_at', { ascending: false }).limit(50);
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      const completed = rows.filter((row) => row.status === 'completed');
      const finalIds = [...new Set(completed.map((row) => String(row.final_id)))];
      const finals = finalIds.length
        ? (await client.from('course_finals').select('id,title').in('id', finalIds)).data ?? []
        : [];
      const finalTitles = new Map(finals.map((row) => [String(row.id), String(row.title)]));
      const courseTitles = new Map<string, string>();
      const courseIds = [...new Set(completed.map((row) => String(row.course_id)))];
      const courses = courseIds.length
        ? (await client.from('courses').select('id,title').in('id', courseIds)).data ?? []
        : [];
      for (const row of courses) {
        if (row.title) courseTitles.set(String(row.id), String(row.title));
      }
      return ok(completed.map((row) => {
        const id = String(row.final_id);
        const courseIdValue = String(row.course_id);
        const finalTitle = finalTitles.get(id) ?? id;
        const courseTitle = courseTitles.get(courseIdValue) ?? '';
        return {
          attemptId: String(row.id),
          finalId: id,
          courseId: courseIdValue as CourseId,
          title: finalTitle,
          courseTitle,
          finalTitle,
          percent: num(row.percent),
          passed: row.passed === true,
          submittedAt: String(row.completed_at ?? row.started_at ?? ''),
        };
      }));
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
