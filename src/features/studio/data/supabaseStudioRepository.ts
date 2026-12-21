import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'expo-crypto';
import { resolveYouTubeVideoId } from '@/features/learning/domain/lessonContent';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { CourseId, CourseSummary, StudioCourseDraft } from '@/contracts/models';
import type { StudioRepository } from '@/contracts/repositories';
import type { Database, Tables } from '@/data/supabase/database.types';
import {
  accountAbortedResult,
  AccountScopeManager,
  defaultAccountScopeManager,
} from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';
import type {
  StudioAnalytics,
  StudioAnnouncement,
  StudioAuditEntry,
  StudioCategory,
  StudioContentReport,
  StudioCourseDetail,
  StudioFinalDetail,
  StudioFinalSummary,
  StudioLearningPath,
  StudioLessonBlock,
  StudioLessonEditor,
  StudioMaterial,
  StudioMiniProject,
  StudioQuizDetail,
  StudioQuizQuestionDetail,
  StudioQuizQuestionInput,
  StudioReviewDecision,
  StudioReviewItem,
  StudioStudent,
  StudioVersion,
} from './studioTypes';
import type { StudioAdminRepository } from './studioAdminRepository';

type LooseRpcClient = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

type StudioRpcDatabase = { public: {
  Tables: Record<never, never>;
  Views: Record<never, never>;
  Functions: {
    api_publish_course: { Args: { p_course: string }; Returns: { revision: number; publishedAt: string } };
    api_restore_course_v2: { Args: { p_course_id: string; p_source_revision: number; p_expected_course_version: number; p_operation_id: string }; Returns: unknown };
    api_create_announcement_v2: { Args: { p_title: string; p_body: string; p_audience: string; p_published: boolean; p_operation_id: string }; Returns: unknown };
    api_save_learning_path_v2: {
      Args: {
        p_path_id: string | null; p_slug: string; p_title: string; p_subtitle: string; p_description: string;
        p_level: string; p_published: boolean; p_purpose: string | null; p_audience: string | null;
        p_prerequisites: unknown; p_skills: unknown; p_next_steps: string | null; p_course_ids: readonly string[];
        p_expected_updated_at: string | null; p_operation_id: string;
      };
      Returns: unknown;
    };
    api_save_course_final_v2: {
      Args: {
        p_course_id: string; p_title: string; p_description: string | null; p_pass_percent: number;
        p_time_limit_seconds: number | null; p_questions: unknown; p_expected_course_version: number; p_operation_id: string;
      };
      Returns: unknown;
    };
    api_set_course_final_published_v2: {
      Args: { p_course_id: string; p_published: boolean; p_expected_course_version: number; p_operation_id: string };
      Returns: unknown;
    };
    api_studio_students: { Args: Record<never, never>; Returns: unknown };
    api_studio_quiz_detail: { Args: { p_quiz_id: string }; Returns: unknown };
    api_save_quiz_questions: { Args: { p_quiz: string; p_questions: unknown }; Returns: unknown };
    api_save_lesson_blocks_v2: {
      Args: { p_lesson_id: string; p_blocks: unknown; p_expected_version: number; p_operation_id: string; p_title?: string };
      Returns: { count?: number; blocks_version?: number };
    };
    api_reorder_course_modules: { Args: { p_course_id: string; p_module_ids: unknown }; Returns: undefined };
    api_reorder_module_lessons: { Args: { p_module_id: string; p_lesson_ids: unknown }; Returns: undefined };
  };
} };

function isValidPassPercent(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 100;
}

function invalidPassPercentError(): Result<never> {
  return err(new AppError({
    code: 'VALIDATION',
    messageKey: 'studio.invalidPassPercent',
    safeMessage: 'Geçme notu 0 ile 100 arasında bir tam sayı olmalıdır.',
  }));
}

function throwStudioRpcError(error: unknown, pendingKey: string, pendingMessage: string): never {
  const candidate = error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  if (code === 'PGRST202' || code === '42883' || (/does not exist|could not find/i.test(message) && /api_/i.test(message))) {
    throw new AppError({ code: 'PENDING', messageKey: pendingKey, safeMessage: pendingMessage, retryable: true });
  }
  if (code === '40001') {
    throw new AppError({
      code: 'CONFLICT',
      messageKey: 'studio.staleVersionConflict',
      safeMessage: 'İçerik başka bir oturumda güncellendi. Lütfen yenileyip tekrar deneyin.',
      retryable: false,
      causeCode: '40001',
    });
  }
  if (code === '55P03') {
    throw new AppError({
      code: 'CONFLICT',
      messageKey: 'studio.lockBusy',
      safeMessage: 'İçerik şu anda başka bir işlem tarafından güncelleniyor. Lütfen tekrar deneyin.',
      retryable: true,
      causeCode: '55P03',
    });
  }
  throw error;
}

interface LooseCountQuery extends PromiseLike<{ count: number | null; error: unknown }> {
  eq(column: string, value: unknown): LooseCountQuery;
}

interface LooseRowQuery extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns?: string): LooseRowQuery;
  eq(column: string, value: unknown): LooseRowQuery;
  in(column: string, values: readonly unknown[]): LooseRowQuery;
  insert(values: Record<string, unknown> | Record<string, unknown>[]): LooseRowQuery;
  update(values: Record<string, unknown>): LooseRowQuery;
  upsert(values: Record<string, unknown> | Record<string, unknown>[]): LooseRowQuery;
  delete(): LooseRowQuery;
  order(column: string, options?: { ascending?: boolean }): LooseRowQuery;
  limit(count: number): LooseRowQuery;
  abortSignal(signal: AbortSignal): LooseRowQuery;
  maybeSingle(): Promise<{ data: Record<string, unknown> | null; error: unknown }>;
}

/** Legacy mobile database types omit a few shared tables; this narrows only those calls. */
function looseRows(client: SupabaseClient<Database>, table: string): LooseRowQuery {
  return (client as unknown as { from(table: string): LooseRowQuery }).from(table);
}

async function countRows(
  client: SupabaseClient<Database>,
  table: string,
  configure?: (query: LooseCountQuery) => LooseCountQuery,
): Promise<number> {
  const column = table === 'questions' ? 'id' : '*';
  const base = (client as unknown as {
    from(table: string): { select(columns: string, options: { count: 'exact'; head: true }): LooseCountQuery };
  }).from(table).select(column, { count: 'exact', head: true });
  const { count, error } = await (configure ? configure(base) : base);
  if (error) throw error;
  return count ?? 0;
}

export interface SupabaseStudioRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
}

function mapCourseRow(row: Tables<'courses'>): CourseSummary {
  const skills = Array.isArray(row.skills_json)
    ? row.skills_json.filter((s: unknown): s is string => typeof s === 'string')
    : [];
  const review = row as Tables<'courses'> & {
    review_status?: CourseSummary['reviewStatus']; review_note?: string | null; review_revision?: number;
  };

  return {
    id: row.id,
    slug: row.slug,
    categoryId: row.category_id ?? null,
    category: null,
    title: row.title,
    subtitle: row.subtitle ?? null,
    description: row.description ?? null,
    coverKey: row.cover_key ?? null,
    coverUrl: null,
    difficulty: row.difficulty as never,
    language: row.language,
    estimatedMinutes: row.estimated_minutes ?? null,
    skills,
    published: row.published,
    contentVersion: row.content_version,
    moduleCount: null,
    lessonCount: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reviewStatus: review.review_status,
    reviewNote: review.review_note ?? null,
    reviewRevision: review.review_revision,
  };
}

/**
 * Role-gated Studio repository for the shared admin contract.
 * Server-authoritative role check via `profiles.role`; students are rejected with FORBIDDEN.
 */
export class SupabaseStudioRepository implements StudioRepository, StudioAdminRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
  async updateCoursePolicy(input: {
    readonly courseId: string;
    readonly requiresProjects: boolean;
    readonly minQuizPercent: number;
    readonly requiresFinal?: boolean;
  }): Promise<Result<void>> {
    return this.withAdmin(async (client, signal) => {
      const { error } = await client.from('courses').update({
        requires_projects: input.requiresProjects,
        min_quiz_percent: Math.max(0, Math.min(100, Math.round(input.minQuizPercent))),
        ...(input.requiresFinal === undefined ? {} : { requires_final: input.requiresFinal }),
      } as never).eq('id', input.courseId).abortSignal(signal);
      if (error) throw error;
      return ok(undefined);
    });
  }

  async listProjects(courseId?: string): Promise<Result<readonly StudioMiniProject[]>> {
    return this.withAdmin(async (client, signal) => {
      let query = looseRows(client, 'mini_projects').select('*')
        .order('updated_at', { ascending: false }).limit(100);
      if (courseId) query = query.eq('course_id', courseId);
      const { data, error } = await query.abortSignal(signal);
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      const courseIds = [...new Set(rows.map((row) => String(row.course_id ?? '')))].filter(Boolean);
      const titles = new Map<string, string>();
      if (courseIds.length) {
        const { data: courses } = await client.from('courses').select('id, title')
          .in('id', courseIds).abortSignal(signal);
        for (const course of courses ?? []) titles.set(course.id, course.title);
      }
      const asList = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
      return ok(rows.map((row) => ({
        id: String(row.id), courseId: String(row.course_id),
        courseTitle: titles.get(String(row.course_id)) ?? '',
        slug: String(row.slug), title: String(row.title), description: String(row.description ?? ''),
        level: String(row.level ?? 'beginner'), estimatedMinutes: Number(row.estimated_minutes ?? 0),
        goals: asList(row.goals_json), requirements: asList(row.requirements_json),
        steps: Array.isArray(row.steps_json)
          ? (row.steps_json as { title?: unknown; description?: unknown }[]).map((step) => ({
            title: String(step.title ?? ''), description: String(step.description ?? ''),
          }))
          : [],
        starterCode: String(row.starter_code ?? ''), starterLanguage: String(row.starter_language ?? 'python'),
        hints: asList(row.hints_json), expectedOutput: String(row.expected_output ?? ''),
        solutionCode: String(row.solution_code ?? ''), solutionLanguage: String(row.solution_language ?? 'python'),
        checklist: asList(row.checklist_json), published: row.published === true,
      })));
    });
  }

  async saveProject(input: {
    readonly projectId?: string;
    readonly courseId: string;
    readonly title: string;
    readonly slug: string;
    readonly description?: string;
    readonly level: 'beginner' | 'intermediate' | 'advanced';
    readonly estimatedMinutes: number;
    readonly goals?: readonly string[];
    readonly requirements?: readonly string[];
    readonly steps?: readonly { readonly title: string; readonly description: string }[];
    readonly starterCode?: string;
    readonly starterLanguage?: string;
    readonly hints?: readonly string[];
    readonly expectedOutput?: string;
    readonly solutionCode?: string;
    readonly solutionLanguage?: string;
    readonly checklist: readonly string[];
    readonly published: boolean;
  }): Promise<Result<{ readonly id: string }>> {
    return this.withAdmin(async (client, signal) => {
      const id = input.projectId ?? `proj-${randomUUID()}`;
      const { error } = await looseRows(client, 'mini_projects').upsert({
        id, course_id: input.courseId, slug: input.slug, title: input.title,
        description: input.description ?? '', level: input.level,
        estimated_minutes: Math.max(0, Math.round(input.estimatedMinutes)),
        goals_json: input.goals ?? [], requirements_json: input.requirements ?? [],
        steps_json: input.steps ?? [], starter_code: input.starterCode ?? '',
        starter_language: input.starterLanguage ?? 'python', hints_json: input.hints ?? [],
        expected_output: input.expectedOutput ?? '', solution_code: input.solutionCode ?? '',
        solution_language: input.solutionLanguage ?? 'python',
        checklist_json: input.checklist, published: input.published,
      }).abortSignal(signal);
      if (error) throw error;
      return ok({ id });
    });
  }

  async setProjectPublished(projectId: string, published: boolean): Promise<Result<void>> {
    return this.withAdmin(async (client, signal) => {
      const { error } = await looseRows(client, 'mini_projects')
        .upsert({ id: projectId, published }).abortSignal(signal);
      if (error) throw error;
      return ok(undefined);
    });
  }

  async listPaths(): Promise<Result<readonly StudioLearningPath[]>> {
    return this.withAdmin(async (client, signal) => {
      const { data, error } = await looseRows(client, 'learning_paths').select('*')
        .order('position', { ascending: true }).limit(100).abortSignal(signal);
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      const ids = rows.map((row) => String(row.id));
      const links = ids.length
        ? ((await looseRows(client, 'learning_path_courses').select('path_id, course_id, position')
          .in('path_id', ids).abortSignal(signal)).data ?? []) as Record<string, unknown>[]
        : [];
      const courseIds = [...new Set(links.map((link) => String(link.course_id)))];
      const titles = new Map<string, string>();
      if (courseIds.length) {
        const { data: courses } = await client.from('courses').select('id, title')
          .in('id', courseIds).abortSignal(signal);
        for (const course of courses ?? []) titles.set(course.id, course.title);
      }
      return ok(rows.map((row) => ({
        id: String(row.id), slug: String(row.slug), title: String(row.title),
        subtitle: String(row.subtitle ?? ''), description: String(row.description ?? ''),
        level: String(row.level ?? 'beginner'), published: row.published === true,
        position: Number(row.position ?? 0), estimatedMinutes: Number(row.estimated_minutes ?? 0),
        courses: links.filter((link) => link.path_id === row.id)
          .map((link) => ({ id: String(link.course_id), title: titles.get(String(link.course_id)) ?? '' })),
      })));
    });
  }

  async savePath(input: {
    readonly pathId?: string;
    readonly title: string;
    readonly slug: string;
    readonly subtitle?: string;
    readonly description?: string;
    readonly level: 'beginner' | 'intermediate' | 'advanced';
    readonly published: boolean;
    readonly courseIds: readonly string[];
    readonly purpose?: string;
    readonly audience?: string;
    readonly prerequisites?: readonly string[];
    readonly skills?: readonly string[];
    readonly nextSteps?: string;
    readonly expectedUpdatedAt?: string | null;
    readonly operationId?: string;
  }): Promise<Result<{ readonly id: string }>> {
    return this.withAdmin(async (client, signal) => {
      let expectedUpdatedAt = input.expectedUpdatedAt;
      if (input.pathId && expectedUpdatedAt === undefined) {
        const { data: existingPath, error: pathReadError } = await looseRows(client, 'learning_paths')
          .select('updated_at').eq('id', input.pathId).abortSignal(signal).maybeSingle();
        if (pathReadError) throw pathReadError;
        expectedUpdatedAt = typeof existingPath?.updated_at === 'string' ? existingPath.updated_at : null;
      }
      const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
      const { data, error } = await studio.rpc('api_save_learning_path_v2', {
        p_path_id: input.pathId ?? null,
        p_slug: input.slug,
        p_title: input.title,
        p_subtitle: input.subtitle ?? '',
        p_description: input.description ?? '',
        p_level: input.level,
        p_published: input.published,
        p_purpose: input.purpose ?? null,
        p_audience: input.audience ?? null,
        p_prerequisites: input.prerequisites ?? [],
        p_skills: input.skills ?? [],
        p_next_steps: input.nextSteps ?? null,
        p_course_ids: input.courseIds,
        p_expected_updated_at: expectedUpdatedAt ?? null,
        p_operation_id: input.operationId?.trim() || randomUUID(),
      }).abortSignal(signal);
      if (error) throwStudioRpcError(error, 'studio.pathSavePending', 'Öğrenme yolu kaydetme servisi sunucuda henüz etkin değil.');
      const saved = (data ?? {}) as { id?: unknown };
      if (typeof saved.id !== 'string') throw new Error('invalid_learning_path_save_result');
      return ok({ id: saved.id });
    });
  }

  async listReports(status?: string): Promise<Result<readonly StudioContentReport[]>> {
    return this.withAdmin(async (client, signal) => {
      let query = looseRows(client, 'content_reports').select('*')
        .order('created_at', { ascending: false }).limit(100);
      if (status) query = query.eq('status', status);
      const { data, error } = await query.abortSignal(signal);
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      const nullable = (value: unknown) => (value === null || value === undefined ? null : String(value));
      return ok(rows.map((row) => ({
        id: String(row.id), category: String(row.category), message: String(row.message),
        status: String(row.status), resolutionNote: nullable(row.resolution_note),
        courseId: nullable(row.course_id), lessonId: nullable(row.lesson_id), quizId: nullable(row.quiz_id),
        reporterName: null,
        createdAt: String(row.created_at), updatedAt: String(row.updated_at),
      })));
    });
  }

  async updateReport(
    reportId: string,
    status: 'open' | 'reviewing' | 'resolved' | 'dismissed',
    resolutionNote?: string,
  ): Promise<Result<void>> {
    return this.withAdmin(async (client, signal) => {
      const { error } = await looseRows(client, 'content_reports')
        .upsert({ id: reportId, status, resolution_note: resolutionNote ?? null }).abortSignal(signal);
      if (error) throw error;
      return ok(undefined);
    });
  }

  async listCourseFinals(): Promise<Result<readonly StudioFinalSummary[]>> {
    return this.withAdmin(async (client, signal) => {
      const { data, error } = await looseRows(client, 'course_finals').select('*')
        .order('updated_at', { ascending: false }).limit(100).abortSignal(signal);
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      const counts = new Map<string, number>();
      if (rows.length) {
        const { data: questions } = await looseRows(client, 'final_questions').select('final_id').abortSignal(signal);
        for (const question of (Array.isArray(questions) ? questions : []) as Record<string, unknown>[]) {
          const key = String(question.final_id);
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
      return ok(rows.map((row) => ({
        id: String(row.id), courseId: String(row.course_id), title: String(row.title),
        description: row.description === null || row.description === undefined ? null : String(row.description),
        version: Number(row.version ?? 1), passPercent: Number(row.pass_percent ?? 70),
        timeLimitSeconds: row.time_limit_seconds === null || row.time_limit_seconds === undefined
          ? null : Number(row.time_limit_seconds),
        published: row.published === true, questionCount: counts.get(String(row.id)) ?? 0,
      })));
    });
  }

  async getFinalEditor(finalId: string): Promise<Result<StudioFinalDetail>> {
    return this.withAdmin(async (client, signal) => {
      const { data: finalRow, error } = await looseRows(client, 'course_finals')
        .select('*').eq('id', finalId).abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!finalRow) return err(notFound('Final sınavı bulunamadı.'));
      const { data: questionRows } = await looseRows(client, 'final_questions').select('*')
        .eq('final_id', finalId).order('position', { ascending: true }).abortSignal(signal);
      const questions = (Array.isArray(questionRows) ? questionRows : []) as Record<string, unknown>[];
      const questionIds = questions.map((question) => String(question.id));
      const options = questionIds.length
        ? ((await looseRows(client, 'final_answer_options').select('*')
          .in('question_id', questionIds).abortSignal(signal)).data ?? []) as Record<string, unknown>[]
        : [];
      return ok({
        final: {
          id: String(finalRow.id), courseId: String(finalRow.course_id), title: String(finalRow.title),
          description: finalRow.description === null || finalRow.description === undefined
            ? null : String(finalRow.description),
          version: Number(finalRow.version ?? 1), passPercent: Number(finalRow.pass_percent ?? 70),
          timeLimitSeconds: finalRow.time_limit_seconds === null || finalRow.time_limit_seconds === undefined
            ? null : Number(finalRow.time_limit_seconds),
          published: finalRow.published === true,
        },
        questions: questions.map((question) => ({
          id: String(question.id), type: String(question.type), prompt: String(question.prompt),
          points: Number(question.points ?? 10),
          explanation: question.explanation === null || question.explanation === undefined
            ? '' : String(question.explanation),
          options: options.filter((option) => option.question_id === question.id).map((option) => ({
            label: String(option.label), isCorrect: option.is_correct === true,
            matchKey: option.match_key === null || option.match_key === undefined
              ? null : String(option.match_key),
          })),
          payload: (question.payload_json ?? {}) as Readonly<Record<string, unknown>>,
        })),
      });
    });
  }

  async saveFinal(input: {
    readonly courseId: string;
    readonly title: string;
    readonly description: string | null;
    readonly passPercent: number;
    readonly timeLimitSeconds: number | null;
    readonly questions: readonly StudioQuizQuestionInput[];
    readonly expectedCourseVersion?: number;
    readonly operationId?: string;
  }): Promise<Result<{ readonly finalId: string; readonly questionCount: number }>> {
    if (input.questions.length === 0) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'studio.finalQuestionsRequired',
        safeMessage: 'Final için en az bir soru gerekli.',
      }));
    }
    if (!isValidPassPercent(input.passPercent)) return invalidPassPercentError();
    return this.withAdmin(async (client, signal) => {
      let expectedCourseVersion = input.expectedCourseVersion;
      if (expectedCourseVersion === undefined) {
        const { data: courseRow, error: courseReadError } = await looseRows(client, 'courses')
          .select('content_version').eq('id', input.courseId).abortSignal(signal).maybeSingle();
        if (courseReadError) throw courseReadError;
        if (!courseRow) return err(notFound('Kurs bulunamadı.'));
        expectedCourseVersion = Number(courseRow.content_version ?? 1);
      }
      const mapped = input.questions.map((question, index) => mapQuizQuestion(question, index));
      const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
      const { data, error } = await studio.rpc('api_save_course_final_v2', {
        p_course_id: input.courseId,
        p_title: input.title,
        p_description: input.description,
        p_pass_percent: input.passPercent,
        p_time_limit_seconds: input.timeLimitSeconds,
        p_questions: mapped.map((question) => ({
          type: question.type,
          prompt: question.prompt,
          payload: question.payload,
          explanation: question.explanation,
          points: question.points,
          options: question.options,
        })),
        p_expected_course_version: expectedCourseVersion,
        p_operation_id: input.operationId?.trim() || randomUUID(),
      }).abortSignal(signal);
      if (error) throwStudioRpcError(error, 'studio.finalSavePending', 'Final kaydetme servisi sunucuda henüz etkin değil.');
      const res = (data ?? {}) as { final_id?: unknown; question_count?: unknown };
      if (typeof res.final_id !== 'string') throw new Error('invalid_final_save_result');
      return ok({ finalId: res.final_id, questionCount: Number(res.question_count ?? mapped.length) });
    });
  }

  async setFinalPublished(
    finalId: string,
    published: boolean,
    options?: { readonly courseId?: string; readonly expectedCourseVersion?: number; readonly operationId?: string },
  ): Promise<Result<void>> {
    return this.withAdmin(async (client, signal) => {
      let courseId = options?.courseId;
      if (!courseId) {
        const { data: finalRow, error: finalReadError } = await looseRows(client, 'course_finals')
          .select('course_id').eq('id', finalId).abortSignal(signal).maybeSingle();
        if (finalReadError) throw finalReadError;
        if (typeof finalRow?.course_id !== 'string') return err(notFound('Final bulunamadı.'));
        courseId = finalRow.course_id;
      }
      let expectedCourseVersion = options?.expectedCourseVersion;
      if (expectedCourseVersion === undefined) {
        const { data: courseRow, error: courseReadError } = await looseRows(client, 'courses')
          .select('content_version').eq('id', courseId).abortSignal(signal).maybeSingle();
        if (courseReadError) throw courseReadError;
        if (!courseRow) return err(notFound('Kurs bulunamadı.'));
        expectedCourseVersion = Number(courseRow.content_version ?? 1);
      }
      const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
      const { error } = await studio.rpc('api_set_course_final_published_v2', {
        p_course_id: courseId,
        p_published: published,
        p_expected_course_version: expectedCourseVersion,
        p_operation_id: options?.operationId?.trim() || randomUUID(),
      }).abortSignal(signal);
      if (error) throwStudioRpcError(error, 'studio.finalPublishPending', 'Final yayınlama servisi sunucuda henüz etkin değil.');
      return ok(undefined);
    });
  }

  constructor(options: SupabaseStudioRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    return this.injectedClient ? ok(this.injectedClient) : getSupabaseClient();
  }

  private async requireStudioRole(
    client: SupabaseClient<Database>,
    epoch: number,
    signal: AbortSignal,
  ): Promise<Result<{ userId: string; isAdmin: boolean }>> {
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (sessionError) return err(mapSupabaseError(sessionError));
    const userId = sessionData.session?.user.id;
    if (!userId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Studio erişimi için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    const scopedId = this.accountScope.getAccountId();
    if (scopedId !== null && scopedId !== userId) return accountAbortedResult();

    const { data: profile, error } = await client
      .from('profiles')
      .select('id, role, account_status')
      .eq('id', userId)
      .maybeSingle();

    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (error) {
      const mapped = mapSupabaseError(error);
      logSafeError(mapped);
      return err(mapped);
    }

    if (!['admin', 'instructor'].includes(profile?.role ?? '') ||
        (profile?.account_status && profile.account_status !== 'active')) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'studio.roleRequired',
          safeMessage: 'Stüdyo özellikleri eğitmen ve yönetici hesaplarına açıktır.',
          causeCode: '42501',
        }),
      );
    }

    return ok({ userId, isAdmin: profile?.role === 'admin' });
  }

  async listManagedCourses(): Promise<Result<readonly CourseSummary[]>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;

    try {
      const courses = () => client.from('courses').select('*').order('updated_at', { ascending: false });
      if (roleRes.data.isAdmin) {
        const { data, error } = await courses().abortSignal(signal);
        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (error) throw error;
        return ok((data ?? []).map(mapCourseRow));
      }

      const userId = roleRes.data.userId;
      const [owned, assignments] = await Promise.all([
        courses().eq('owner_id', userId).abortSignal(signal),
        looseRows(client, 'course_assignments').select('course_id').eq('instructor_id', userId).abortSignal(signal),
      ]);
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (owned.error || assignments.error) throw owned.error ?? assignments.error;

      const byId = new Map((owned.data ?? []).map((course) => [course.id, course]));
      const assignedIds = (Array.isArray(assignments.data) ? assignments.data : [])
        .map((row: { course_id?: unknown }) => row.course_id)
        .filter((id): id is string => typeof id === 'string' && !byId.has(id));
      if (assignedIds.length > 0) {
        const { data, error } = await courses().in('id', assignedIds).abortSignal(signal);
        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (error) throw error;
        for (const course of data ?? []) byId.set(course.id, course);
      }

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      return ok([...byId.values()]
        .sort((left, right) => right.updated_at.localeCompare(left.updated_at))
        .map(mapCourseRow));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async getCourseStats(courseId: string): Promise<Result<{ readonly enrollments: number; readonly completedEnrollments: number; readonly avgProgressPercent: number; readonly quizAttempts: number; readonly lessonCount: number }>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;
    const { data, error } = await (client as unknown as LooseRpcClient).rpc('instructor_course_stats', { p_course_id: courseId });
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (error) return err(mapSupabaseError(error));
    const payload = (data ?? {}) as Record<string, unknown>;
    return ok({
      enrollments: Number(payload.enrollments ?? 0),
      completedEnrollments: Number(payload.completedEnrollments ?? 0),
      avgProgressPercent: Number(payload.avgProgressPercent ?? 0),
      quizAttempts: Number(payload.quizAttempts ?? 0),
      lessonCount: Number(payload.lessonCount ?? 0),
    });
  }

  async listReviewQueue(): Promise<Result<readonly StudioReviewItem[]>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;
    if (!roleRes.data.isAdmin) return err(new AppError({
      code: 'FORBIDDEN', messageKey: 'studio.adminRequired', safeMessage: 'İnceleme kuyruğu yalnızca yöneticilere açıktır.',
    }));
    const { data, error } = await looseRows(client, 'courses')
      .select('*')
      .in('review_status', ['submitted', 'approved'])
      .order('submitted_at', { ascending: true })
      .limit(100)
      .abortSignal(signal);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (error) return err(mapSupabaseError(error));
    const rows = Array.isArray(data) ? data : [];
    return ok(rows.map((row) => {
      const record = row as Record<string, unknown>;
      const status = String(record.review_status ?? 'submitted');
      return {
        id: String(record.id),
        title: String(record.title ?? ''),
        slug: String(record.slug ?? ''),
        ownerId: typeof record.owner_id === 'string' ? record.owner_id : null,
        submittedAt: typeof record.submitted_at === 'string' ? record.submitted_at : null,
        reviewStatus: (['draft', 'submitted', 'changes_requested', 'approved', 'published', 'archived'] as const).includes(status as never)
          ? (status as StudioReviewItem['reviewStatus'])
          : 'submitted',
        reviewNote: typeof record.review_note === 'string' ? record.review_note : null,
        ...(typeof record.review_revision === 'number' ? { reviewRevision: record.review_revision } : {}),
      };
    }));
  }

  async reviewCourse(input: {
    readonly courseId: string;
    readonly decision: StudioReviewDecision;
    readonly note?: string | null;
    readonly expectedRevision?: number;
  }): Promise<Result<void>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;
    if (!roleRes.data.isAdmin) return err(new AppError({
      code: 'FORBIDDEN', messageKey: 'studio.adminRequired', safeMessage: 'İnceleme kararı yalnızca yöneticiler tarafından verilebilir.',
    }));
    const { data, error } = await (client as unknown as LooseRpcClient).rpc('admin_review_course', {
      p_course_id: input.courseId,
      p_decision: input.decision,
      p_note: input.note ?? null,
      ...(input.expectedRevision === undefined ? {} : { p_expected_revision: input.expectedRevision }),
    });
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if ((error as { code?: string } | null)?.code === '40001') return err(new AppError({
      code: 'CONFLICT', messageKey: 'studio.staleReview', safeMessage: 'Eğitimin inceleme durumu değişti. Güncel durumu kontrol edin.',
    }));
    if (error) return err(mapSupabaseError(error));
    if (data === false) return err(new AppError({ code: 'NOT_FOUND', messageKey: 'studio.courseNotFound', safeMessage: 'Eğitim bulunamadı.' }));
    return ok(undefined);
  }

  async submitCourseForReview(courseId: CourseId): Promise<Result<void>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;
    const { error } = await (client as unknown as LooseRpcClient).rpc('instructor_submit_review', {
      p_course_id: courseId,
    });
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (error) return err(mapSupabaseError(error));
    return ok(undefined);
  }

  async saveCourseDraft(draft: StudioCourseDraft): Promise<Result<CourseSummary>> {
    if (draft.published) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'studio.publishActionRequired',
        safeMessage: 'Kursu yayımlamak için yayınlama işlemini kullanın.',
      }));
    }
    if (!draft.title.trim() || !draft.slug.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'studio.invalidDraft',
          safeMessage: 'Kurs başlığı ve kısa adı zorunludur.',
          causeCode: 'STUDIO_DRAFT_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;

    try {
      const fields = {
        slug: draft.slug, title: draft.title, subtitle: draft.subtitle, description: draft.description,
        category_id: draft.categoryId, difficulty: draft.difficulty,
      };
      const courses = client.from('courses');
      const query = draft.id
        ? courses.update(fields).eq('id', draft.id)
        : courses.insert({
            ...fields,
            id: `course-${randomUUID()}`,
            published: false,
            review_status: 'draft',
            owner_id: roleRes.data.userId,
          } as never);
      const { data, error } = await query.select('*').abortSignal(signal).maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error || !data) {
        const mapped = mapSupabaseError(error ?? { code: 'UNKNOWN' });
        logSafeError(mapped);
        return err(mapped);
      }

      return ok(mapCourseRow(data));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async setCoursePublished(courseId: CourseId, published: boolean): Promise<Result<CourseSummary>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;

    try {
      if (published) {
        const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
        const { error } = await studio.rpc('api_publish_course', { p_course: courseId }).abortSignal(signal);
        if (error) throw error;
        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      }
      const courses = client.from('courses');
      const query = published
        ? courses.select('*').eq('id', courseId)
        : courses.update({ published: false }).eq('id', courseId).select('*');
      const { data, error } = await query.abortSignal(signal).maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error || !data) {
        const mapped = mapSupabaseError(error ?? { code: 'P0002' });
        logSafeError(mapped);
        return err(mapped);
      }
      if (data.published !== published) {
        return err(new AppError({
          code: 'CONFLICT', messageKey: 'studio.publishConflict',
          safeMessage: 'Yayın durumu başka bir işlemle değişti. Kurs listesini yenileyin.',
        }));
      }

      return ok(mapCourseRow(data));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  // ---------------------------------------------------------------------------
  // Shared StudioAdminRepository surface (V10.2 TASK 01)
  // ---------------------------------------------------------------------------

  private async withAdmin<T>(
    run: (client: SupabaseClient<Database>, signal: AbortSignal, userId: string, isAdmin: boolean) => Promise<Result<T>>,
  ): Promise<Result<T>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;
    try {
      const result = await run(client, signal, roleRes.data.userId, roleRes.data.isAdmin);
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      return result;
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapStudioError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async getCourse(courseId: string): Promise<Result<StudioCourseDetail>> {
    return this.withAdmin(async (client, signal, userId, isAdmin) => {
      const { data: course, error: courseError } = await client
        .from('courses').select('*').eq('id', courseId).abortSignal(signal).maybeSingle();
      if (courseError) throw courseError;
      if (!course) return err(notFound('Kurs bulunamadı.'));
      if (!isAdmin && course.owner_id !== userId) {
        const { data: assignment, error } = await looseRows(client, 'course_assignments').select('course_id')
          .eq('course_id', courseId).eq('instructor_id', userId).abortSignal(signal).maybeSingle();
        if (error) throw error;
        if (!assignment) return err(notFound('Yönetebileceğiniz bir eğitim bulunamadı.'));
      }

      const { data: modules, error: moduleError } = await client
        .from('course_modules').select('*').eq('course_id', courseId)
        .order('position', { ascending: true }).abortSignal(signal);
      if (moduleError) throw moduleError;

      const moduleRows = modules ?? [];
      const moduleIds = moduleRows.map((module) => module.id);
      const lessonRows = moduleIds.length
        ? (await client.from('lessons').select('*').in('module_id', moduleIds)
          .order('position', { ascending: true }).abortSignal(signal)).data ?? []
        : [];
      const lessonIds = lessonRows.map((lesson) => lesson.id);
      const blockRows = lessonIds.length
        ? (await client.from('lesson_blocks').select('*').in('lesson_id', lessonIds)
          .order('position', { ascending: true }).abortSignal(signal)).data ?? []
        : [];
      const { data: quizzes, error: quizError } = await client
        .from('quizzes').select('id, lesson_id, title, pass_percent, question_count')
        .eq('course_id', courseId).abortSignal(signal);
      if (quizError) throw quizError;

      const quizByLesson = new Map((quizzes ?? []).map((quiz) => [quiz.lesson_id, quiz]));
      const detailModules = moduleRows.map((module) => ({
        id: module.id,
        name: module.name,
        description: module.description ?? '',
        position: module.position ?? 0,
        lessons: lessonRows.filter((lesson) => lesson.module_id === module.id).map((lesson) => {
          const blocks = blockRows.filter((block) => block.lesson_id === lesson.id);
          const quiz = quizByLesson.get(lesson.id);
          return {
            id: lesson.id,
            title: lesson.title,
            type: lesson.type,
            position: lesson.position ?? 0,
            preview: lesson.preview,
            blocksVersion: lesson.blocks_version,
            body: blocks.find((block) => block.type === 'markdown')
              ? String((blocks.find((block) => block.type === 'markdown')?.payload_json as { text?: unknown } | null)?.text ?? '')
              : '',
            youtubeUrl: blocks.find((block) => block.type === 'youtube')
              ? String((blocks.find((block) => block.type === 'youtube')?.payload_json as { url?: unknown } | null)?.url ?? '')
              : null,
            materials: blocks.filter((block) => block.type === 'resource').map((block) => {
              const payload = (block.payload_json ?? {}) as { title?: unknown; url?: unknown; description?: unknown };
              return {
                id: block.id,
                title: String(payload.title ?? 'Materyal'),
                url: String(payload.url ?? ''),
                description: typeof payload.description === 'string' ? payload.description : null,
              };
            }),
            quiz: quiz
              ? {
                id: quiz.id,
                title: quiz.title,
                passPercent: quiz.pass_percent,
                questionCount: quiz.question_count ?? 0,
              }
              : null,
          };
        }),
      }));

      return ok({
        course: mapCourseRow(course),
        outcomes: Array.isArray(course.outcomes_json)
          ? course.outcomes_json.filter((outcome): outcome is string => typeof outcome === 'string')
          : [],
        prerequisites: Array.isArray(course.prerequisites_json)
          ? course.prerequisites_json.filter((prerequisite): prerequisite is string => typeof prerequisite === 'string')
          : [],
        // The shared contract has no completion-policy columns yet (BACKEND_GAPS: MISSING).
        policy: { requiresProjects: false, minQuizPercent: 0, requiresFinal: false },
        modules: detailModules,
      });
    });
  }

  async updateCourse(input: Parameters<StudioAdminRepository['updateCourse']>[0]): Promise<Result<CourseSummary>> {
    return this.withAdmin(async (client, signal) => {
      const { data, error } = await client.from('courses')
        .update({
          title: input.title,
          subtitle: input.subtitle,
          description: input.description,
          ...(input.difficulty !== undefined && { difficulty: input.difficulty }),
          ...(input.categoryId !== undefined && { category_id: input.categoryId }),
          ...(input.outcomes !== undefined && { outcomes_json: [...input.outcomes] }),
          ...(input.prerequisites !== undefined && { prerequisites_json: [...input.prerequisites] }),
          ...(input.coverKey !== undefined && { cover_key: input.coverKey }),
        })
        .eq('id', input.courseId).select('*').abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!data) return err(notFound('Kurs bulunamadı.'));
      return ok(mapCourseRow(data));
    });
  }

  async addModule(courseId: string, name: string): Promise<Result<{ readonly id: string }>> {
    return this.withAdmin(async (client, signal) => {
      const { data: last } = await client.from('course_modules').select('position')
        .eq('course_id', courseId).order('position', { ascending: false }).limit(1).abortSignal(signal).maybeSingle();
      const { data, error } = await client.from('course_modules')
        .insert({ id: `mod-${randomUUID()}`, course_id: courseId, name, position: (last?.position ?? 0) + 1 })
        .select('id').abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!data) return err(notFound('Modül oluşturulamadı.'));
      return ok({ id: data.id });
    });
  }

  async reorderModules(courseId: string, moduleIds: readonly string[]): Promise<Result<void>> {
    return this.withAdmin(async (client) => {
      const { error } = await (client as unknown as LooseRpcClient).rpc('api_reorder_course_modules', {
        p_course_id: courseId, p_module_ids: [...moduleIds],
      });
      if (error) throw error;
      return ok(undefined);
    });
  }

  async addLesson(moduleId: string, title: string): Promise<Result<{ readonly id: string }>> {
    return this.withAdmin(async (client, signal) => {
      const { data: last } = await client.from('lessons').select('position')
        .eq('module_id', moduleId).order('position', { ascending: false }).limit(1).abortSignal(signal).maybeSingle();
      const { data, error } = await client.from('lessons')
        .insert({
          id: `lesson-${randomUUID()}`, module_id: moduleId, title, type: 'reading',
          position: (last?.position ?? 0) + 1,
        })
        .select('id').abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!data) return err(notFound('Ders oluşturulamadı.'));
      return ok({ id: data.id });
    });
  }

  async reorderLessons(moduleId: string, lessonIds: readonly string[]): Promise<Result<void>> {
    return this.withAdmin(async (client) => {
      const { error } = await (client as unknown as LooseRpcClient).rpc('api_reorder_module_lessons', {
        p_module_id: moduleId, p_lesson_ids: [...lessonIds],
      });
      if (error) throw error;
      return ok(undefined);
    });
  }

  async updateLesson(input: {
    readonly lessonId: string; readonly title: string; readonly body: string;
    readonly youtubeUrl?: string | null; readonly expectedVersion?: number;
  }): Promise<Result<void>> {
    const title = input.title.trim();
    const youtubeUrl = input.youtubeUrl?.trim();
    if (!title || (youtubeUrl && !resolveYouTubeVideoId(youtubeUrl))) {
      return err(new AppError({ code: 'VALIDATION', messageKey: 'studio.invalidLesson',
        safeMessage: 'Geçerli bir ders başlığı ve varsa bir YouTube bağlantısı girin.' }));
    }
    const current = await this.getLessonEditor(input.lessonId);
    if (!current.ok) return current;
    let blocks = replaceFirstLessonBlock(current.data.blocks, 'markdown', 'text', input.body);
    if (input.youtubeUrl !== undefined) blocks = replaceFirstLessonBlock(blocks, 'youtube', 'url', youtubeUrl ?? '');
    const save = await this.saveLessonBlocks(input.lessonId, blocks, input.expectedVersion ?? current.data.blocksVersion, title);
    return save.ok ? ok(undefined) : save;
  }

  async setLessonPreview(lessonId: string, preview: boolean): Promise<Result<void>> {
    return this.withAdmin(async (client, signal) => {
      const { error } = await client.from('lessons')
        .update({ preview }).eq('id', lessonId).abortSignal(signal);
      if (error) throw error;
      return ok(undefined);
    });
  }

  async addYoutube(lessonId: string, url: string): Promise<Result<void>> {
    if (!resolveYouTubeVideoId(url)) return err(new AppError({ code: 'VALIDATION', messageKey: 'studio.invalidLessonVideo',
      safeMessage: 'Geçerli bir YouTube bağlantısı girin.' }));
    const current = await this.getLessonEditor(lessonId);
    if (!current.ok) return current;
    const blocks = [...current.data.blocks, { type: 'youtube', payload: { url } }];
    const save = await this.saveLessonBlocks(lessonId, blocks, current.data.blocksVersion);
    return save.ok ? ok(undefined) : save;
  }

  async getAnalytics(): Promise<Result<StudioAnalytics>> {
    return this.withAdmin(async (client) => {
      const [
        courses, publishedCourses, modules, lessons, quizzes, questions,
        enrollments, completedLessons, quizAttempts, finalAttempts, supportRequests,
        courseLikes, bookmarks, announcements,
      ] = await Promise.all([
        countRows(client, 'courses'),
        countRows(client, 'courses', (query) => query.eq('published', true)),
        countRows(client, 'course_modules'),
        countRows(client, 'lessons'),
        countRows(client, 'quizzes'),
        countRows(client, 'questions'),
        countRows(client, 'enrollments'),
        countRows(client, 'lesson_progress', (query) => query.eq('status', 'completed')),
        countRows(client, 'quiz_attempts'),
        countRows(client, 'final_attempts'),
        countRows(client, 'support_requests'),
        countRows(client, 'course_likes'),
        countRows(client, 'course_bookmarks'),
        countRows(client, 'notifications'),
      ]);
      return ok({
        courses,
        publishedCourses,
        modules,
        lessons,
        quizzes,
        questions,
        enrollments,
        completedLessons,
        quizAttempts,
        finalAttempts,
        supportRequests,
        courseLikes,
        bookmarks,
        unreadNotifications: announcements,
      });
    });
  }

  async listCategories(): Promise<Result<readonly StudioCategory[]>> {
    return this.withAdmin(async (client, signal) => {
      const { data, error } = await client.from('categories').select('*')
        .order('position', { ascending: true }).abortSignal(signal);
      if (error) throw error;
      return ok((data ?? []).map(mapCategoryRow));
    });
  }

  async createCategory(input: { readonly name: string; readonly slug: string; readonly accent?: string }): Promise<Result<StudioCategory>> {
    return this.withAdmin(async (client, signal) => {
      const { data: last } = await client.from('categories').select('position')
        .order('position', { ascending: false }).limit(1).abortSignal(signal).maybeSingle();
      const { data, error } = await client.from('categories')
        .insert({
          id: `cat-${randomUUID()}`, name: input.name, slug: input.slug,
          accent: input.accent ?? '#0032A0', position: (last?.position ?? 0) + 1,
        })
        .select('*').abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!data) return err(notFound('Kategori oluşturulamadı.'));
      return ok(mapCategoryRow(data));
    });
  }

  async updateCategory(input: {
    readonly categoryId: string; readonly name?: string; readonly description?: string; readonly accent?: string;
  }): Promise<Result<void>> {
    return this.withAdmin(async (client, signal) => {
      const patch: { name?: string; description?: string; accent?: string } = {};
      if (input.name !== undefined) patch.name = input.name;
      if (input.description !== undefined) patch.description = input.description;
      if (input.accent !== undefined) patch.accent = input.accent;
      const { error } = await client.from('categories').update(patch)
        .eq('id', input.categoryId).abortSignal(signal);
      if (error) throw error;
      return ok(undefined);
    });
  }

  async listStudents(): Promise<Result<readonly StudioStudent[]>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    return this.withAdmin(async (_client, signal) => {
      const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
      const { data, error } = await studio.rpc('api_studio_students').abortSignal(signal);
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      return ok(rows.map((row) => {
        const item = row as {
          id: string; name: string; email: string; enrolled: number;
          completedLessons: number; lastActivityAt: string | null;
        };
        return {
          id: item.id,
          displayName: item.name,
          email: item.email,
          role: 'user',
          enrollments: item.enrolled,
          completedLessons: item.completedLessons,
          quizAttempts: 0,
          lastActivityAt: item.lastActivityAt ?? null,
        };
      }));
    });
  }

  async createAnnouncement(input: {
    readonly title: string;
    readonly body: string;
    readonly audience?: 'all' | 'students' | 'admins';
    readonly published?: boolean;
    readonly operationId?: string;
  }): Promise<Result<StudioAnnouncement>> {
    return this.withAdmin(async (client, signal) => {
      const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
      const { data, error } = await studio.rpc('api_create_announcement_v2', {
        p_title: input.title,
        p_body: input.body,
        p_audience: input.audience ?? 'all',
        p_published: input.published ?? true,
        p_operation_id: input.operationId?.trim() || randomUUID(),
      }).abortSignal(signal);
      if (error) throwStudioRpcError(error, 'studio.announcementCreatePending', 'Duyuru oluşturma servisi sunucuda henüz etkin değil.');
      if (!data) return err(notFound('Duyuru oluşturulamadı.'));
      const row = data as {
        id: string; title: string; body: string; audience: StudioAnnouncement['audience'];
        published: boolean; publish_at?: string; created_at: string;
      };
      return ok({
        id: row.id, title: row.title, body: row.body, audience: row.audience,
        published: row.published, publishAt: row.publish_at ?? row.created_at, createdAt: row.created_at,
      });
    });
  }

  async updateAnnouncement(id: string, input: { readonly published?: boolean }): Promise<Result<void>> {
    return this.withAdmin(async (client, signal) => {
      const { error } = await looseRows(client, 'announcements')
        .update({
          ...(input.published !== undefined ? { published: input.published } : {}),
          ...(input.published !== undefined ? { publish_at: new Date().toISOString() } : {}),
        })
        .eq('id', id)
        .abortSignal(signal);
      if (error) throw error;
      return ok(undefined);
    });
  }

  async listAnnouncements(): Promise<Result<readonly StudioAnnouncement[]>> {
    return this.withAdmin(async (client, signal) => {
      const { data, error } = await looseRows(client, 'announcements').select('*')
        .order('created_at', { ascending: false }).limit(50).abortSignal(signal);
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as {
        id: string; title: string; body: string; audience: StudioAnnouncement['audience'];
        published: boolean; publish_at: string; created_at: string;
      }[];
      return ok(rows.map((row) => ({
        id: row.id, title: row.title, body: row.body, audience: row.audience,
        published: row.published, publishAt: row.publish_at, createdAt: row.created_at,
      })));
    });
  }

  async listAudit(): Promise<Result<readonly StudioAuditEntry[]>> {
    return this.withAdmin(async (client, signal) => {
      const [legacy, roleEvents] = await Promise.all([
        looseRows(client, 'audit_logs').select('*')
          .order('created_at', { ascending: false }).limit(100).abortSignal(signal),
        looseRows(client, 'audit_events').select('*')
          .order('created_at', { ascending: false }).limit(100).abortSignal(signal),
      ]);
      if (legacy.error && roleEvents.error) throw legacy.error;
      const legacyRows = (!legacy.error && Array.isArray(legacy.data) ? legacy.data : []) as {
        id: string; actor_id: string | null; action: string; target_type: string;
        target_id: string | null; created_at: string;
      }[];
      const eventRows = (!roleEvents.error && Array.isArray(roleEvents.data) ? roleEvents.data : []) as {
        id: number | string; actor_id: string | null; action: string; entity_type: string;
        entity_id: string | null; created_at: string;
      }[];
      const mapped: StudioAuditEntry[] = [
        ...legacyRows.map((row) => ({
          id: String(row.id),
          actorProfileId: row.actor_id ?? null,
          actorName: null,
          action: row.action,
          targetType: row.target_type,
          targetId: row.target_id ?? null,
          createdAt: row.created_at,
        })),
        ...eventRows.map((row) => ({
          id: `event-${String(row.id)}`,
          actorProfileId: row.actor_id ?? null,
          actorName: null,
          action: row.action,
          targetType: row.entity_type,
          targetId: row.entity_id ?? null,
          createdAt: row.created_at,
        })),
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100);
      return ok(mapped);
    });
  }

  async listVersions(courseId: string): Promise<Result<readonly StudioVersion[]>> {
    return this.withAdmin(async (client, signal) => {
      const { data, error } = await looseRows(client, 'course_revisions')
        .select('id, revision, created_by, created_at').eq('course_id', courseId)
        .order('revision', { ascending: false }).limit(50).abortSignal(signal);
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []) as {
        id: string; revision: number; created_by: string | null; created_at: string;
      }[];
      return ok(rows.map((row) => ({
        id: row.id, version: row.revision, createdBy: row.created_by ?? null, createdAt: row.created_at,
      })));
    });
  }

  async restoreVersion(
    courseId: string,
    versionId: string,
    options?: { readonly expectedCourseVersion?: number; readonly operationId?: string },
  ): Promise<Result<CourseSummary>> {
    return this.withAdmin(async (client, signal) => {
      const { data: revision, error: readError } = await looseRows(client, 'course_revisions')
        .select('revision').eq('id', versionId).eq('course_id', courseId).abortSignal(signal).maybeSingle();
      if (readError) throw readError;
      if (!revision) return err(notFound('Sürüm bulunamadı.'));
      let expectedCourseVersion = options?.expectedCourseVersion;
      if (expectedCourseVersion === undefined) {
        const { data: courseRow, error: courseReadError } = await looseRows(client, 'courses')
          .select('content_version').eq('id', courseId).abortSignal(signal).maybeSingle();
        if (courseReadError) throw courseReadError;
        if (!courseRow) return err(notFound('Kurs bulunamadı.'));
        expectedCourseVersion = Number(courseRow.content_version ?? 1);
      }
      const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
      const { error } = await studio.rpc('api_restore_course_v2', {
        p_course_id: courseId,
        p_source_revision: Number(revision.revision),
        p_expected_course_version: expectedCourseVersion,
        p_operation_id: options?.operationId?.trim() || randomUUID(),
      }).abortSignal(signal);
      if (error) throwStudioRpcError(error, 'studio.restorePending', 'Sürüm geri yükleme servisi sunucuda henüz etkin değil.');
      const { data, error: courseError } = await client.from('courses')
        .select('*').eq('id', courseId).abortSignal(signal).maybeSingle();
      if (courseError) throw courseError;
      if (!data) return err(notFound('Kurs bulunamadı.'));
      return ok(mapCourseRow(data));
    });
  }

  async addMaterial(input: {
    readonly lessonId: string; readonly title: string; readonly url: string; readonly description?: string;
  }): Promise<Result<StudioMaterial>> {
    return this.withAdmin(async (client, signal) => {
      const position = await nextBlockPosition(client, input.lessonId, signal);
      const id = `blk-${randomUUID()}`;
      const { error } = await client.from('lesson_blocks').insert({
        id, lesson_id: input.lessonId, type: 'resource', position,
        payload_json: { title: input.title, url: input.url, description: input.description ?? null },
      }).abortSignal(signal);
      if (error) throw error;
      return ok({ id, title: input.title, url: input.url, description: input.description ?? null });
    });
  }

  async deleteMaterial(lessonId: string, blockId: string): Promise<Result<void>> {
    return this.withAdmin(async (client, signal) => {
      const { error } = await client.from('lesson_blocks').delete()
        .eq('id', blockId).eq('lesson_id', lessonId).abortSignal(signal);
      if (error) throw error;
      return ok(undefined);
    });
  }

  async getLessonEditor(lessonId: string): Promise<Result<StudioLessonEditor>> {
    return this.withAdmin(async (client, signal, _userId, isAdmin) => {
      const { data: lesson, error } = await client.from('lessons')
        .select('id, title, module_id, blocks_version').eq('id', lessonId).abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!lesson) return err(notFound('Ders bulunamadı.'));
      if (!isAdmin) {
        const { data: module, error: moduleError } = await client.from('course_modules')
          .select('course_id').eq('id', lesson.module_id).abortSignal(signal).maybeSingle();
        if (moduleError) throw moduleError;
        if (!module) return err(notFound('Ders bulunamadı.'));
        const { data: allowed, error: accessError } = await (client as unknown as LooseRpcClient)
          .rpc('is_course_instructor', { p_course_id: module.course_id });
        if (accessError) throw accessError;
        if (allowed !== true) return err(notFound('Yönetebileceğiniz bir ders bulunamadı.'));
      }
      const { data: blocks, error: blockError } = await client.from('lesson_blocks')
        .select('id, type, payload_json').eq('lesson_id', lessonId)
        .order('position', { ascending: true }).abortSignal(signal);
      if (blockError) throw blockError;
      return ok({
        lessonId: lesson.id,
        title: lesson.title,
        blocksVersion: lesson.blocks_version,
        blocks: (blocks ?? []).map((block) => ({
          id: block.id, type: block.type,
          payload: (block.payload_json ?? {}) as Readonly<Record<string, unknown>>,
        })),
      });
    });
  }

  async saveLessonBlocks(
    lessonId: string,
    blocks: readonly StudioLessonBlock[],
    expectedVersion?: number,
    title?: string,
    operationId?: string,
  ): Promise<Result<{ readonly blocks: number }>> {
    return this.withAdmin(async (client, signal) => {
      let resolvedVersion = expectedVersion;
      if (resolvedVersion === undefined) {
        const { data: lessonRow, error: lessonReadError } = await looseRows(client, 'lessons')
          .select('blocks_version').eq('id', lessonId).abortSignal(signal).maybeSingle();
        if (lessonReadError) throw lessonReadError;
        if (!lessonRow) return err(notFound('Ders bulunamadı.'));
        resolvedVersion = Number(lessonRow.blocks_version ?? 1);
      }
      const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
      const { data, error } = await studio.rpc('api_save_lesson_blocks_v2', {
        p_lesson_id: lessonId,
        p_blocks: blocks.map(({ id, type, payload }) => ({ id: id ?? null, type, payload })),
        p_expected_version: resolvedVersion,
        p_operation_id: operationId?.trim() || randomUUID(),
        ...(title === undefined ? {} : { p_title: title }),
      }).abortSignal(signal);
      if (error) throwStudioRpcError(error, 'studio.lessonSavePending', 'Güvenli ders kaydetme sunucuda henüz etkin değil.');
      const count = typeof data === 'number'
        ? data
        : typeof (data as { count?: unknown } | null)?.count === 'number'
          ? Number((data as { count: number }).count)
          : null;
      if (count === null) throw new Error('invalid_lesson_save_result');
      return ok({ blocks: count });
    });
  }

  async getQuizQuestions(lessonId: string): Promise<Result<StudioQuizDetail>> {
    return this.withAdmin(async (client, signal) => {
      const { data: quiz, error } = await client.from('quizzes')
        .select('id, title, pass_percent').eq('lesson_id', lessonId)
        .abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!quiz) return ok<StudioQuizDetail>({ quiz: null, questions: [] });
      const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
      const { data, error: rpcError } = await studio.rpc('api_studio_quiz_detail', { p_quiz_id: quiz.id })
        .abortSignal(signal);
      if (rpcError) throw rpcError;
      const payload = data as unknown as {
        questions?: readonly {
          id: string; type: string; prompt: string; points: number; position: number;
          payload: Record<string, unknown>; explanation: string;
          options: readonly { id: string; label: string; isCorrect: boolean; matchKey: string | null; position: number }[];
        }[];
      } | null;
      return ok<StudioQuizDetail>({
        quiz: { id: quiz.id, title: quiz.title, passPercent: quiz.pass_percent },
        questions: (payload?.questions ?? []).map((question): StudioQuizQuestionDetail => ({
          id: question.id,
          type: question.type,
          prompt: question.prompt,
          points: question.points,
          explanation: question.explanation ?? '',
          options: (question.options ?? []).map((option) => ({
            label: option.label, isCorrect: option.isCorrect, matchKey: option.matchKey ?? null,
          })),
          payload: question.payload ?? {},
        })),
      });
    });
  }

  async saveQuizQuestions(input: {
    readonly lessonId: string;
    readonly title: string;
    readonly passPercent: number;
    readonly questions: readonly StudioQuizQuestionInput[];
  }): Promise<Result<{ readonly questionCount: number }>> {
    if (input.questions.length === 0) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'studio.quizQuestionsRequired',
        safeMessage: 'Sınav için en az bir soru gerekli.',
      }));
    }
    if (!isValidPassPercent(input.passPercent)) return invalidPassPercentError();
    return this.withAdmin(async (client, signal) => {
      const { data: lesson, error: lessonError } = await client.from('lessons')
        .select('id, module_id').eq('id', input.lessonId).abortSignal(signal).maybeSingle();
      if (lessonError) throw lessonError;
      if (!lesson) return err(notFound('Ders bulunamadı.'));
      const { data: module } = await client.from('course_modules')
        .select('course_id').eq('id', lesson.module_id).abortSignal(signal).maybeSingle();
      if (!module) return err(notFound('Modül bulunamadı.'));

      const { data: existing, error: existingError } = await client.from('quizzes')
        .select('id').eq('lesson_id', input.lessonId).abortSignal(signal).maybeSingle();
      if (existingError) throw existingError;

      let quizId = existing?.id;
      if (!quizId) {
        quizId = `quiz-${randomUUID()}`;
        const { error } = await client.from('quizzes').insert({
          id: quizId, lesson_id: input.lessonId, course_id: module.course_id,
          title: input.title, pass_percent: input.passPercent, quiz_version: 1,
          question_count: 0, time_limit_seconds: 600,
        }).abortSignal(signal);
        if (error) throw error;
      } else {
        const { error } = await client.from('quizzes')
          .update({ title: input.title, pass_percent: input.passPercent })
          .eq('id', quizId).abortSignal(signal);
        if (error) throw error;
      }

      const questions = input.questions.map((question, index) => ({
        ...mapQuizQuestion(question, index),
      }));
      const studio = client as unknown as SupabaseClient<StudioRpcDatabase>;
      const { error } = await studio.rpc('api_save_quiz_questions', { p_quiz: quizId, p_questions: questions })
        .abortSignal(signal);
      if (error) throw error;
      return ok({ questionCount: questions.length });
    });
  }
}

// ---------------------------------------------------------------------------
// Helpers for the Supabase studio surface
// ---------------------------------------------------------------------------

function notFound(message: string): AppError {
  return new AppError({ code: 'NOT_FOUND', messageKey: 'studio.notFound', safeMessage: message, retryable: false });
}

function mapStudioError(caught: unknown): AppError {
  const message = caught && typeof caught === 'object' && 'message' in caught
    ? String((caught as { message?: unknown }).message ?? '')
    : '';
  if (message.includes('ADMIN_REQUIRED')) {
    return new AppError({
      code: 'FORBIDDEN', messageKey: 'studio.roleRequired',
      safeMessage: 'Studio özellikleri yalnızca yöneticiler içindir.', causeCode: '42501',
    });
  }
  if (message.includes('QUIZ_HAS_ATTEMPTS')) {
    return new AppError({
      code: 'CONFLICT', messageKey: 'studio.quizLocked',
      safeMessage: 'Bu sınav çözüldüğü için soruları değiştirilemez. Yeni bir sürüm açın.',
      causeCode: 'QUIZ_HAS_ATTEMPTS',
    });
  }
  if (message.includes('course_content_frozen')) {
    return new AppError({ code: 'CONFLICT', messageKey: 'studio.courseContentFrozen',
      safeMessage: 'İncelemedeki veya yayındaki eğitimin içeriği değiştirilemez.' });
  }
  if (message.includes('stale_lesson_blocks')) {
    return new AppError({ code: 'CONFLICT', messageKey: 'studio.staleLessonBlocks',
      safeMessage: 'Ders içeriği başka bir işlemle değişti. Kaydetmeden önce güncel içeriği açın.' });
  }
  if (message.includes('QUIZ_NOT_FOUND')) return notFound('Sınav bulunamadı.');
  return mapSupabaseError(caught);
}

function mapCategoryRow(row: Tables<'categories'>): StudioCategory {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? '',
    accent: row.accent ?? '#0032A0',
    artworkKey: row.artwork_key ?? '',
    position: row.position ?? 0,
  };
}

async function nextBlockPosition(
  client: SupabaseClient<Database>,
  lessonId: string,
  signal: AbortSignal,
): Promise<number> {
  const { data } = await client.from('lesson_blocks').select('position')
    .eq('lesson_id', lessonId).order('position', { ascending: false })
    .limit(1).abortSignal(signal).maybeSingle();
  return (data?.position ?? 0) + 1;
}

function replaceFirstLessonBlock(
  blocks: readonly StudioLessonBlock[], type: 'markdown' | 'youtube', field: 'text' | 'url', value: string,
): readonly StudioLessonBlock[] {
  const index = blocks.findIndex((block) => block.type === type);
  if (index === -1) return value.trim() ? [...blocks, { type, payload: { [field]: value } }] : blocks;
  if (!value.trim()) return blocks.filter((_, position) => position !== index);
  return blocks.map((block, position) => position === index
    ? { ...block, payload: { ...block.payload, [field]: value } } : block);
}

/** Mirrors the local authority question parser so both providers store identical payloads. */
export function mapQuizQuestion(question: StudioQuizQuestionInput, index: number) {
  const prompt = question.prompt.trim();
  if (!prompt) {
    throw new AppError({ code: 'VALIDATION', messageKey: 'studio.quizPrompt', safeMessage: `Soru ${index + 1} için başlık gerekli.` });
  }
  const points = question.points ?? 1;
  const explanation = question.explanation ?? '';
  const labels = question.options ?? [];
  const optionAnswers = (correct: readonly number[]) => labels.map((label, optionIndex) => ({
    label, isCorrect: correct.includes(optionIndex), matchKey: null as string | null, position: optionIndex + 1,
  }));
  const correct = (exactlyOne: boolean) => {
    const value = question.correctIndexes ?? [];
    if (value.length === 0 || (exactlyOne && value.length !== 1)) {
      throw new AppError({
        code: 'VALIDATION', messageKey: 'studio.quizCorrectIndex',
        safeMessage: `Soru ${index + 1} için ${exactlyOne ? 'tek' : 'en az bir'} doğru seçenek gerekli.`,
      });
    }
    return [...new Set(value)];
  };

  switch (question.type) {
    case 'single':
      return { type: 'single', prompt, points, explanation, payload: {}, options: optionAnswers(correct(true)) };
    case 'boolean':
      return {
        type: 'boolean', prompt, points, explanation, payload: {},
        options: optionAnswers(correct(true)),
      };
    case 'multiple':
      return {
        type: 'multiple', prompt, points, explanation,
        payload: { minSelections: 1, maxSelections: Math.max(1, labels.length) },
        options: optionAnswers(correct(false)),
      };
    case 'fill': {
      const accepted = question.accepted ?? [];
      if (accepted.length === 0) {
        throw new AppError({ code: 'VALIDATION', messageKey: 'studio.quizAccepted', safeMessage: `Soru ${index + 1} için kabul edilen cevap gerekli.` });
      }
      return {
        type: 'fill', prompt, points, explanation,
        payload: {
          placeholder: question.placeholder ?? null,
          maxLength: 500,
          caseSensitive: question.caseSensitive === true,
        },
        options: accepted.map((label, optionIndex) => ({ label, isCorrect: true, matchKey: null, position: optionIndex + 1 })),
      };
    }
    case 'ordering':
      return {
        type: 'ordering', prompt, points, explanation, payload: {},
        options: labels.map((label, optionIndex) => ({
          label, isCorrect: false, matchKey: String(optionIndex + 1), position: optionIndex + 1,
        })),
      };
    case 'matching': {
      const pairs = question.pairs ?? [];
      if (pairs.length < 2) {
        throw new AppError({ code: 'VALIDATION', messageKey: 'studio.quizPairs', safeMessage: `Soru ${index + 1} için en az iki eşleştirme gerekli.` });
      }
      return {
        type: 'matching', prompt, points, explanation,
        payload: { matchOptions: [...new Set(pairs.map((pair) => pair.right))] },
        options: pairs.map((pair, optionIndex) => ({
          label: pair.left, isCorrect: false, matchKey: pair.right, position: optionIndex + 1,
        })),
      };
    }
    case 'image': {
      const regions = question.regions ?? [];
      const imageUrl = question.imageUrl?.trim();
      if (!imageUrl || regions.length === 0) {
        throw new AppError({ code: 'VALIDATION', messageKey: 'studio.quizImage', safeMessage: `Soru ${index + 1} için görsel ve bölgeler gerekli.` });
      }
      const correctRegions = regions.filter((region) => region.isCorrect).length;
      if (correctRegions !== 1) {
        throw new AppError({ code: 'VALIDATION', messageKey: 'studio.quizImageRegion', safeMessage: `Soru ${index + 1} için tek doğru bölge gerekli.` });
      }
      return {
        type: 'image', prompt, points, explanation,
        payload: {
          imageUrl,
          imageAlt: question.imageAlt ?? '',
          aspectRatio: question.aspectRatio && question.aspectRatio > 0 ? question.aspectRatio : 16 / 9,
          selectionMode: 'region',
          regions: regions.map(({ isCorrect: _isCorrect, ...region }) => region),
        },
        options: regions.map((region, optionIndex) => ({
          label: region.label, isCorrect: region.isCorrect, matchKey: region.regionId, position: optionIndex + 1,
        })),
      };
    }
    default:
      throw new AppError({ code: 'VALIDATION', messageKey: 'studio.quizType', safeMessage: `Soru ${index + 1} türü desteklenmiyor.` });
  }
}
