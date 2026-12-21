import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { Database } from '@/data/supabase/database.types';
import type {
  ContentReportInput,
  LearningPathDetail,
  LearningPathSummary,
  MiniProject,
  MiniProjectProgress,
  MyLearningPath,
} from '@/features/learning/domain/studentExtrasTypes';
import { enrollSharedCourse } from '@/features/learning/data/sharedLearning';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';

type Row = Record<string, unknown>;

interface LooseQuery extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns?: string): LooseQuery;
  eq(column: string, value: unknown): LooseQuery;
  in(column: string, values: readonly unknown[]): LooseQuery;
  insert(values: Record<string, unknown>): LooseQuery;
  order(column: string, options?: { ascending?: boolean }): LooseQuery;
  limit(count: number): LooseQuery;
  maybeSingle(): Promise<{ data: Row | null; error: unknown }>;
  abortSignal(signal: AbortSignal): LooseQuery;
}

function loose(client: SupabaseClient<Database>): { from(t: string): LooseQuery } {
  return client as unknown as { from(t: string): LooseQuery };
}

const asList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const asRows = (value: unknown): Row[] => (Array.isArray(value) ? value as Row[] : []);
function checkedRows(result: { data: unknown; error: unknown }): Row[] {
  if (result.error) throw result.error;
  return asRows(result.data);
}
const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const nullable = (value: unknown): string | null =>
  value === null || value === undefined ? null : String(value);

function resolveClient(injected?: SupabaseClient<Database>): Result<SupabaseClient<Database>> {
  return injected ? ok(injected) : getSupabaseClient();
}

/* -------------------------------------------------------------------------- */
/* Learning paths                                                              */
/* -------------------------------------------------------------------------- */

export class SupabaseLearningPathsRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;

  constructor(options: { readonly client?: SupabaseClient<Database>; readonly accountScope?: AccountScopeManager } = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
  }

  private async currentUserId(client: SupabaseClient<Database>): Promise<string | null> {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    return data.session?.user.id ?? null;
  }

  private async loadCatalog(client: SupabaseClient<Database>) {
    const paths = checkedRows(await loose(client).from('learning_paths').select('*')
      .eq('published', true).order('position', { ascending: true }));
    const ids = paths.map((path) => String(path.id));
    const links = ids.length
      ? checkedRows(await loose(client).from('learning_path_courses').select('*').in('path_id', ids))
      : [];
    const courseIds = [...new Set(links.map((link) => String(link.course_id)))];
    const courses = courseIds.length
      ? checkedRows(await client.from('courses').select('id, slug, title, subtitle, cover_key, difficulty, estimated_minutes, category_id')
        .in('id', courseIds))
      : [];
    const categoryIds = [...new Set(courses.map((course) => course.category_id).filter(Boolean).map(String))];
    const categories = categoryIds.length
      ? checkedRows(await loose(client).from('categories').select('id, slug, name').in('id', categoryIds))
      : [];
    const modules = courseIds.length
      ? checkedRows(await loose(client).from('course_modules').select('id, course_id').in('course_id', courseIds))
      : [];
    const moduleIds = modules.map((module) => String(module.id));
    const lessons = moduleIds.length
      ? checkedRows(await loose(client).from('lessons').select('id, module_id').in('module_id', moduleIds))
      : [];
    const userId = await this.currentUserId(client);
    const enrollments = userId
      ? checkedRows(await client.from('enrollments').select('course_id, enrolled_at, completed_at').eq('profile_id', userId))
      : [];
    const progress = userId
      ? checkedRows(await loose(client).from('course_progress').select('course_id, percent, completed_at').eq('profile_id', userId))
      : [];
    const lessonProgress = userId
      ? checkedRows(await loose(client).from('lesson_progress').select('lesson_id, status').eq('profile_id', userId))
      : [];
    return { paths, links, courses, categories, modules, lessons, enrollments, progress, lessonProgress };
  }

  private courseStats(data: Awaited<ReturnType<SupabaseLearningPathsRepository['loadCatalog']>>) {
    const moduleCourse = new Map(data.modules.map((module) => [String(module.id), String(module.course_id)]));
    const totals = new Map<string, number>();
    const courseOfLesson = new Map<string, string>();
    for (const lesson of data.lessons) {
      const courseId = moduleCourse.get(String(lesson.module_id));
      if (!courseId) continue;
      totals.set(courseId, (totals.get(courseId) ?? 0) + 1);
      courseOfLesson.set(String(lesson.id), courseId);
    }
    const completed = new Map<string, number>();
    for (const row of data.lessonProgress) {
      if (row.status !== 'completed') continue;
      const courseId = courseOfLesson.get(String(row.lesson_id));
      if (courseId) completed.set(courseId, (completed.get(courseId) ?? 0) + 1);
    }
    const percent = new Map(data.progress.map((row) => [String(row.course_id), num(row.percent)]));
    const completedCourse = new Set(data.progress.filter((row) => row.completed_at).map((row) => String(row.course_id)));
    const enrolled = new Map(data.enrollments.map((row) => [String(row.course_id), String(row.enrolled_at ?? '')]));
    return { totals, completed, percent, completedCourse, enrolled };
  }

  private summarize(
    path: Row,
    data: Awaited<ReturnType<SupabaseLearningPathsRepository['loadCatalog']>>,
    stats: ReturnType<SupabaseLearningPathsRepository['courseStats']>,
  ): LearningPathSummary {
    const linked = data.links.filter((link) => link.path_id === path.id).map((link) => String(link.course_id));
    const enrolledCount = linked.filter((id) => stats.enrolled.has(id)).length;
    const completedCount = linked.filter((id) => stats.completedCourse.has(id)).length;
    const percents = linked.map((id) => stats.percent.get(id) ?? 0);
    return {
      id: String(path.id),
      slug: String(path.slug),
      title: String(path.title),
      subtitle: String(path.subtitle ?? ''),
      description: String(path.description ?? ''),
      purpose: String(path.purpose ?? ''),
      audience: String(path.audience ?? ''),
      prerequisites: asList(path.prerequisites_json),
      skills: asList(path.skills_json),
      nextSteps: String(path.next_steps ?? ''),
      level: (String(path.level ?? 'beginner') as LearningPathSummary['level']),
      estimatedMinutes: num(path.estimated_minutes),
      position: num(path.position),
      courseCount: linked.length,
      completedCourses: completedCount,
      enrolled: enrolledCount > 0,
      percent: percents.length ? Math.round(percents.reduce((sum, value) => sum + value, 0) / percents.length) : 0,
    };
  }

  async list(): Promise<Result<readonly LearningPathSummary[]>> {
    const clientRes = resolveClient(this.injectedClient);
    if (!clientRes.ok) return clientRes;
    try {
      const client = clientRes.data;
      const data = await this.loadCatalog(client);
      const stats = this.courseStats(data);
      return ok(data.paths.map((path) => this.summarize(path, data, stats)));
    } catch (error) {
      return err(mapSupabaseError(error));
    }
  }

  async listMine(): Promise<Result<readonly MyLearningPath[]>> {
    const listRes = await this.list();
    if (!listRes.ok) return listRes;
    const mine = listRes.data.filter((path) => path.enrolled).map((path) => ({
      ...path,
      enrollmentStatus: (path.percent >= 100 ? 'completed' : 'active') as 'active' | 'completed',
      enrolledAt: '',
    }));
    return ok(mine);
  }

  async get(slugOrId: string): Promise<Result<LearningPathDetail>> {
    const clientRes = resolveClient(this.injectedClient);
    if (!clientRes.ok) return clientRes;
    try {
      const client = clientRes.data;
      const data = await this.loadCatalog(client);
      const stats = this.courseStats(data);
      const path = data.paths.find((row) => row.id === slugOrId || row.slug === slugOrId);
      if (!path) {
        return err(new AppError({
          code: 'NOT_FOUND', messageKey: 'learningPaths.notFound',
          safeMessage: 'Öğrenme yolu bulunamadı.', retryable: false,
        }));
      }
      const summary = this.summarize(path, data, stats);
      const linked = data.links.filter((link) => link.path_id === path.id)
        .sort((a, b) => num(a.position) - num(b.position))
        .map((link) => String(link.course_id));
      const categoryById = new Map(data.categories.map((category) => [String(category.id), category]));
      const courses = linked.map((courseId) => {
        const course = data.courses.find((row) => row.id === courseId) ?? {};
        const category = categoryById.get(String(course.category_id));
        return {
          id: String(course.id ?? courseId),
          slug: String(course.slug ?? courseId),
          title: String(course.title ?? courseId),
          subtitle: String(course.subtitle ?? ''),
          coverKey: nullable(course.cover_key),
          difficulty: String(course.difficulty ?? 'beginner'),
          estimatedMinutes: num(course.estimated_minutes),
          category: { slug: String(category?.slug ?? ''), name: String(category?.name ?? '') },
          completedLessons: stats.completed.get(courseId) ?? 0,
          totalLessons: stats.totals.get(courseId) ?? 0,
          percent: stats.percent.get(courseId) ?? 0,
          completed: stats.completedCourse.has(courseId),
        };
      });
      const enrolledCount = linked.filter((id) => stats.enrolled.has(id)).length;
      return ok({
        ...summary,
        enrollmentStatus: linked.length > 0 && linked.every((id) => stats.completedCourse.has(id))
          ? 'completed'
          : enrolledCount > 0 ? 'active' : null,
        courses,
      });
    } catch (error) {
      return err(mapSupabaseError(error));
    }
  }

  async enroll(pathId: string): Promise<Result<{ readonly pathId: string }>> {
    const clientRes = resolveClient(this.injectedClient);
    if (!clientRes.ok) return clientRes;
    try {
      const client = clientRes.data;
      const userId = await this.currentUserId(client);
      if (!userId) {
        return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'error.authRequired', safeMessage: 'Giriş yapmanız gerekiyor.', causeCode: '28000' }));
      }
      const links = asRows((await loose(client).from('learning_path_courses').select('course_id').eq('path_id', pathId)).data);
      const courseIds = links.map((link) => String(link.course_id));
      if (courseIds.length === 0) {
        return err(new AppError({ code: 'NOT_FOUND', messageKey: 'learningPaths.notFound', safeMessage: 'Öğrenme yolu bulunamadı.', retryable: false }));
      }
      const failures: string[] = [];
      for (const courseId of courseIds) {
        try {
          await enrollSharedCourse(client, userId, courseId, new AbortController().signal);
        } catch {
          failures.push(courseId);
        }
      }
      if (failures.length > 0) {
        return err(new AppError({
          code: 'CONFLICT', messageKey: 'learningPaths.partialEnroll',
          safeMessage: `${failures.length} kursa kayıt tamamlanamadı. Tekrar deneyin.`,
          causeCode: 'PARTIAL_ENROLL', details: { failedCourses: failures.length },
        }));
      }
      return ok({ pathId });
    } catch (error) {
      return err(mapSupabaseError(error));
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Mini projects                                                               */
/* -------------------------------------------------------------------------- */

function mapProject(row: Row, progressRow?: Row): MiniProject {
  return {
    id: String(row.id),
    courseId: String(row.course_id),
    slug: String(row.slug),
    title: String(row.title),
    description: String(row.description ?? ''),
    level: String(row.level ?? 'beginner'),
    estimatedMinutes: num(row.estimated_minutes),
    goals: asList(row.goals_json),
    requirements: asList(row.requirements_json),
    steps: Array.isArray(row.steps_json)
      ? (row.steps_json as Row[]).map((step) => ({ title: String(step.title ?? ''), description: String(step.description ?? '') }))
      : [],
    starterCode: String(row.starter_code ?? ''),
    starterLanguage: String(row.starter_language ?? 'python'),
    hints: asList(row.hints_json),
    expectedOutput: String(row.expected_output ?? ''),
    checklist: asList(row.checklist_json),
    ...(row.solution_code ? { solutionCode: String(row.solution_code) } : {}),
    ...(row.solution_language ? { solutionLanguage: String(row.solution_language) } : {}),
    progress: {
      checkedIndexes: Array.isArray(progressRow?.checked_indexes) ? progressRow!.checked_indexes as number[] : [],
      completed: Boolean(progressRow?.completed_at),
      updatedAt: nullable(progressRow?.updated_at),
    },
  };
}

export class SupabaseMiniProjectRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;

  constructor(options: { readonly client?: SupabaseClient<Database>; readonly accountScope?: AccountScopeManager } = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
  }

  private async progressByProject(client: SupabaseClient<Database>, projectIds: readonly string[]): Promise<Map<string, Row>> {
    const { data: session } = await client.auth.getSession();
    const userId = session.session?.user.id;
    if (!userId || projectIds.length === 0) return new Map();
    const rows = checkedRows(await loose(client).from('mini_project_progress').select('*')
      .eq('profile_id', userId).in('project_id', [...projectIds]));
    return new Map(rows.map((row) => [String(row.project_id), row]));
  }

  async listForCourse(courseSlug: string): Promise<Result<readonly MiniProject[]>> {
    const clientRes = resolveClient(this.injectedClient);
    if (!clientRes.ok) return clientRes;
    try {
      const client = clientRes.data;
      const { data: course, error: courseError } = await client.from('courses').select('id').eq('slug', courseSlug).maybeSingle();
      if (courseError) throw courseError;
      const courseId = course?.id ?? courseSlug;
      const rows = checkedRows(await loose(client).from('mini_projects').select('*')
        .eq('course_id', courseId).eq('published', true));
      const progress = await this.progressByProject(client, rows.map((row) => String(row.id)));
      return ok(rows.map((row) => mapProject(row, progress.get(String(row.id)))));
    } catch (error) {
      return err(mapSupabaseError(error));
    }
  }

  async get(projectSlug: string): Promise<Result<MiniProject>> {
    const clientRes = resolveClient(this.injectedClient);
    if (!clientRes.ok) return clientRes;
    try {
      const client = clientRes.data;
      const { data: row, error } = await loose(client).from('mini_projects').select('*')
        .eq('slug', projectSlug).maybeSingle();
      if (error) throw error;
      if (!row || row.published !== true) {
        return err(new AppError({ code: 'NOT_FOUND', messageKey: 'projects.notFound', safeMessage: 'Proje bulunamadı.', retryable: false }));
      }
      const progress = await this.progressByProject(client, [String(row.id)]);
      return ok(mapProject(row, progress.get(String(row.id))));
    } catch (error) {
      return err(mapSupabaseError(error));
    }
  }

  async saveProgress(
    projectId: string,
    input: { readonly checkedIndexes: readonly number[]; readonly completed: boolean },
  ): Promise<Result<MiniProjectProgress>> {
    const clientRes = resolveClient(this.injectedClient);
    if (!clientRes.ok) return clientRes;
    try {
      const client = clientRes.data;
      const rpcClient = client as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
      const { data, error } = await rpcClient.rpc('api_project_progress', {
        p_project: projectId,
        p_checked: [...input.checkedIndexes].sort((a, b) => a - b),
      });
      if (error) throw error;
      const result = (data ?? {}) as Row;
      return ok({
        checkedIndexes: [...input.checkedIndexes].sort((a, b) => a - b),
        completed: result.completed === true,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      return err(mapSupabaseError(error));
    }
  }

  async listMine(): Promise<Result<readonly MiniProject[]>> {
    const clientRes = resolveClient(this.injectedClient);
    if (!clientRes.ok) return clientRes;
    try {
      const client = clientRes.data;
      const { data: session } = await client.auth.getSession();
      const userId = session.session?.user.id;
      if (!userId) return ok([]);
      const progressRows = checkedRows(await loose(client).from('mini_project_progress').select('*')
        .eq('profile_id', userId));
      const ids = progressRows.map((row) => String(row.project_id));
      if (ids.length === 0) return ok([]);
      const rows = checkedRows(await loose(client).from('mini_projects').select('*').in('id', ids).eq('published', true));
      const progress = new Map(progressRows.map((row) => [String(row.project_id), row]));
      return ok(rows.map((row) => mapProject(row, progress.get(String(row.id)))));
    } catch (error) {
      return err(mapSupabaseError(error));
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Content reports                                                             */
/* -------------------------------------------------------------------------- */

export class SupabaseContentReportsRepository {
  private readonly injectedClient?: SupabaseClient<Database>;

  constructor(options: { readonly client?: SupabaseClient<Database> } = {}) {
    this.injectedClient = options.client;
  }

  async submit(input: ContentReportInput): Promise<Result<{ readonly id: string }>> {
    const message = input.message.trim();
    if (message.length < 5 || message.length > 2000) {
      return err(new AppError({ code: 'VALIDATION', messageKey: 'contentReport.message', safeMessage: 'Bildirim metni 5 ile 2000 karakter arasında olmalı.', retryable: false }));
    }
    const clientRes = resolveClient(this.injectedClient);
    if (!clientRes.ok) return clientRes;
    try {
      const client = clientRes.data;
      const { data: session } = await client.auth.getSession();
      const userId = session.session?.user.id;
      if (!userId) {
        return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'contentReport.authRequired', safeMessage: 'Bildirim için giriş yapın.', causeCode: '28000' }));
      }
      const duplicate = asRows((await loose(client).from('content_reports').select('id, created_at')
        .eq('profile_id', userId).eq('message', message).limit(1)).data);
      if (duplicate.length > 0) {
        return err(new AppError({ code: 'CONFLICT', messageKey: 'contentReport.duplicate', safeMessage: 'Bu bildirimi kısa süre önce gönderdiniz.', retryable: false, causeCode: 'DUPLICATE_REPORT' }));
      }
      const { data, error } = await loose(client).from('content_reports').insert({
        profile_id: userId,
        category: input.category,
        message,
        ...(input.courseId ? { course_id: input.courseId } : {}),
        ...(input.lessonId ? { lesson_id: input.lessonId } : {}),
        ...(input.quizId ? { quiz_id: input.quizId } : {}),
      }).select('id').maybeSingle();
      if (error) throw error;
      if (!data?.id) throw new Error('insert returned no id');
      return ok({ id: String(data.id) });
    } catch (error) {
      return err(mapSupabaseError(error));
    }
  }
}
