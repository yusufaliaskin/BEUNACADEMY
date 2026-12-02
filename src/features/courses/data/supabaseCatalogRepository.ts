import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  Category,
  CourseDetail,
  CourseId,
  CourseListQuery,
  CourseModule,
  CourseProgress,
  CourseSortOption,
  CourseSummary,
  Enrollment,
  LessonAsset,
  LessonBlock,
  LessonDetail,
  LessonId,
  LessonProgress,
  LessonSummary,
  OperationId,
  PaginatedResult,
  QuizSummaryDto,
} from '@/contracts/models';
import type { CatalogRepository } from '@/contracts/repositories';
import type { Database, Json, Tables } from '@/data/supabase/database.types';
import { sha256Hex } from '@/features/assessment/domain/canonicalHash';
import { matchesTurkishSearch } from '@/features/discovery/domain/searchUtils';
import { enrollSharedCourse, sharedLearningClient, type SharedEnrollmentRow } from '@/features/learning/data/sharedLearning';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';
import type { BeunPackageManager } from '@/storage/beun/beunPackageManager';
import {
  DEFAULT_CATALOG_TTL_MS,
  DEFAULT_CURRICULUM_TTL_MS,
  type BeunCacheEngine,
} from '@/storage/cache/beunCacheEngine';

const ALLOWED_SORTS: ReadonlySet<CourseSortOption> = new Set(['newest', 'duration', 'title']);
const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 50;

export interface LearnerCourseEntry {
  readonly course: CourseSummary;
  readonly progress: CourseProgress;
  readonly lastLessonTitle: string | null;
}

export interface SupabaseCatalogRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly sharedContract?: boolean;
  readonly accountScope?: AccountScopeManager;
  readonly cacheEngine?: BeunCacheEngine;
  readonly packageManager?: BeunPackageManager;
}

function asStringArray(value: Json): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function asRecord(value: Json): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function mapCategoryRow(row: Tables<'categories'>): Category {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? null,
    accent: row.accent ?? null,
    artworkKey: row.artwork_key ?? null,
    position: row.position,
  };
}

function mapCourseSummaryRow(
  row: Tables<'courses'>,
  category: Category | null,
  stats: { module_count: number; lesson_count: number } | null,
): CourseSummary {
  return {
    id: row.id,
    slug: row.slug,
    categoryId: row.category_id ?? null,
    category: category
      ? {
          id: category.id,
          slug: category.slug,
          name: category.name,
          accent: category.accent,
        }
      : null,
    title: row.title,
    subtitle: row.subtitle ?? null,
    description: row.description ?? null,
    coverKey: row.cover_key ?? null,
    coverUrl: null,
    difficulty: row.difficulty,
    language: row.language,
    estimatedMinutes: row.estimated_minutes ?? null,
    skills: asStringArray(row.skills_json),
    published: row.published,
    contentVersion: row.content_version,
    moduleCount: stats ? stats.module_count : null,
    lessonCount: stats ? stats.lesson_count : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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

function mapCourseProgressRow(row: Tables<'course_progress'>): CourseProgress {
  return {
    id: row.id,
    profileId: row.profile_id,
    courseId: row.course_id,
    percent: row.percent,
    completedLessons: row.completed_lessons,
    totalLessons: row.total_lessons,
    completedModules: row.completed_modules,
    totalModules: row.total_modules,
    lastLessonId: row.last_lesson_id ?? null,
    lastActivityAt: row.last_activity_at ?? null,
    completedAt: row.completed_at ?? null,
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

function mapModuleRow(row: Tables<'course_modules'>): CourseModule {
  return {
    id: row.id,
    courseId: row.course_id,
    name: row.name,
    description: row.description ?? null,
    position: row.position,
    completionRequirement: row.completion_requirement,
  };
}

function mapLessonSummaryRow(row: Tables<'lessons'>): LessonSummary {
  return {
    id: row.id,
    moduleId: row.module_id,
    title: row.title,
    type: row.type,
    estimatedMinutes: row.estimated_minutes ?? null,
    objective: row.objective ?? null,
    blocksVersion: row.blocks_version,
    completionRule: row.completion_rule,
    preview: row.preview,
    position: row.position,
    xpReward: row.xp_reward,
  };
}

function mapLessonBlockRow(row: Tables<'lesson_blocks'>): LessonBlock {
  const payload = asRecord(row.payload_json);
  const base = { id: row.id, lessonId: row.lesson_id, position: row.position };

  switch (row.type) {
    case 'heading':
      return {
        ...base,
        type: 'heading',
        level: typeof payload.level === 'number' ? payload.level : 2,
        text: typeof payload.text === 'string' ? payload.text : '',
      };
    case 'paragraph':
    case 'markdown':
      return {
        ...base,
        type: row.type,
        text: typeof payload.text === 'string' ? payload.text : '',
      };
    case 'callout':
      return {
        ...base,
        type: 'callout',
        title: typeof payload.title === 'string' ? payload.title : null,
        text: typeof payload.text === 'string' ? payload.text : '',
      };
    case 'bullets':
      return {
        ...base,
        type: 'bullets',
        points: Array.isArray(payload.points)
          ? payload.points.filter((p): p is string => typeof p === 'string')
          : [],
      };
    case 'code':
      return {
        ...base,
        type: 'code',
        language: typeof payload.language === 'string' ? payload.language : 'text',
        code: typeof payload.code === 'string' ? payload.code : '',
        filename: typeof payload.filename === 'string' ? payload.filename : null,
      };
    case 'video':
      return {
        ...base,
        type: 'video',
        provider: typeof payload.provider === 'string' ? payload.provider : 'native',
        videoId: typeof payload.videoId === 'string' ? payload.videoId : null,
        uri: typeof payload.uri === 'string' ? payload.uri : null,
        caption: typeof payload.caption === 'string' ? payload.caption : null,
      };
    case 'image':
      return {
        ...base,
        type: 'image',
        src: typeof payload.src === 'string' ? payload.src : '',
        alt: typeof payload.alt === 'string' ? payload.alt : '',
        caption: typeof payload.caption === 'string' ? payload.caption : null,
      };
    default:
      return {
        ...base,
        type: 'unknown',
        rawType: row.type,
      };
  }
}

function mapLessonAssetRow(row: Tables<'lesson_assets'>): LessonAsset {
  return {
    id: row.id,
    lessonId: row.lesson_id,
    kind: row.kind,
    uri: row.uri,
    bytes: row.bytes ?? null,
    checksum: row.checksum ?? null,
    version: row.version,
  };
}

function mapQuizSummaryRow(row: Tables<'quizzes'>): QuizSummaryDto {
  return {
    id: row.id,
    lessonId: row.lesson_id ?? null,
    courseId: row.course_id,
    title: row.title,
    description: row.description ?? null,
    version: row.quiz_version,
    questionCount: row.question_count,
    timeLimitSeconds: row.time_limit_seconds ?? null,
    passPercent: row.pass_percent,
    xpReward: row.xp_reward,
    position: row.position,
  };
}

/**
 * Supabase-backed CatalogRepository + idempotent enrollment.
 * Enforces published-only visibility, Turkish search, allowlisted sorting,
 * cursor pagination, stale-response guards, and null metadata fidelity.
 */
export class SupabaseCatalogRepository implements CatalogRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly sharedContract: boolean;
  private readonly accountScope: AccountScopeManager;
  private readonly cacheEngine?: BeunCacheEngine;
  private readonly packageManager?: BeunPackageManager;
  private readonly inFlightEnrollments = new Map<
    string,
    { readonly payloadHash: string; readonly promise: Promise<Result<Enrollment>> }
  >();
  private readonly completedEnrollments = new Map<
    string,
    { readonly payloadHash: string; readonly data: Enrollment }
  >();

  constructor(options: SupabaseCatalogRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.sharedContract = options.sharedContract ?? !options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    this.cacheEngine = options.cacheEngine;
    this.packageManager = options.packageManager;
  }

  private getPrivateCacheScope(): string {
    const accountId = this.accountScope.getAccountId();
    return accountId ? `user:${accountId}` : 'public';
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

  async listLearnerCourses(accountId: string, cursor: number, completed: boolean, resumeOnly = false): Promise<Result<PaginatedResult<LearnerCourseEntry>>> {
    const clientResult = this.resolveClient();
    if (!clientResult.ok) return clientResult;
    const client = clientResult.data;
    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    try {
      const session = await client.auth.getSession();
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (session.error) return err(mapSupabaseError(session.error));
      if (!accountId || session.data.session?.user.id !== accountId || this.accountScope.getAccountId() !== accountId) {
        return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'error.authRequired', safeMessage: 'Öğrenimlerinizi görmek için oturum açın.' }));
      }
      const offset = Math.max(0, Math.trunc(cursor));
      if (resumeOnly) {
        const page = await client.from('lesson_progress').select('*').eq('profile_id', accountId)
          .eq('status', 'in_progress').order('updated_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset + 20);
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (page.error) return err(mapSupabaseError(page.error));
        const rows = page.data ?? [];
        const visible = rows.slice(0, 20);
        if (!visible.length) return ok({ items: [], nextCursor: null, hasMore: false });
        const ids = [...new Set(visible.map((row) => row.course_id))];
        const [courses, progress, lessons] = await Promise.all([
          client.from('courses').select('*').in('id', ids).eq('published', true),
          client.from('course_progress').select('*').eq('profile_id', accountId).in('course_id', ids).is('completed_at', null),
          client.from('lessons').select('id,title,module_id').in('id', visible.map((row) => row.lesson_id)),
        ]);
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (courses.error) return err(mapSupabaseError(courses.error));
        if (progress.error) return err(mapSupabaseError(progress.error));
        if (lessons.error) return err(mapSupabaseError(lessons.error));
        const moduleIds = [...new Set((lessons.data ?? []).map((lesson) => lesson.module_id))];
        const modules = moduleIds.length ? await client.from('course_modules').select('id,course_id').in('id', moduleIds) : { data: [], error: null };
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (modules.error) return err(mapSupabaseError(modules.error));
        const courseMap = new Map((courses.data ?? []).map((course) => [course.id, course]));
        const progressMap = new Map((progress.data ?? []).map((row) => [row.course_id, row]));
        const lessonMap = new Map((lessons.data ?? []).map((lesson) => [lesson.id, lesson]));
        const moduleMap = new Map((modules.data ?? []).map((module) => [module.id, module.course_id]));
        const items = visible.flatMap((row) => {
          const course = courseMap.get(row.course_id);
          const courseProgress = progressMap.get(row.course_id);
          const lesson = lessonMap.get(row.lesson_id);
          return course && courseProgress && lesson && moduleMap.get(lesson.module_id) === row.course_id ? [{ course: mapCourseSummaryRow(course, null, null), progress: { ...mapCourseProgressRow(courseProgress), lastLessonId: row.lesson_id }, lastLessonTitle: lesson.title }] : [];
        });
        return ok({ items, hasMore: rows.length > 20, nextCursor: rows.length > 20 ? String(offset + 20) : null });
      }
      let query = client.from('course_progress').select('*').eq('profile_id', accountId);
      query = completed ? query.not('completed_at', 'is', null) : query.is('completed_at', null);
      const page = await query.order('last_activity_at', { ascending: false, nullsFirst: false }).order('id', { ascending: true }).range(offset, offset + 20);
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (page.error) return err(mapSupabaseError(page.error));
      const rows = page.data ?? [];
      const visibleRows = rows.slice(0, 20);
      if (!visibleRows.length) return ok({ items: [], nextCursor: null, hasMore: false });
      const courseIds = visibleRows.map((row) => row.course_id);
      const lessonIds = visibleRows.flatMap((row) => row.last_lesson_id ? [row.last_lesson_id] : []);
      const [courses, lessons] = await Promise.all([
        client.from('courses').select('*').in('id', courseIds).eq('published', true),
        lessonIds.length ? client.from('lessons').select('id,title').in('id', lessonIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (courses.error) return err(mapSupabaseError(courses.error));
      if (lessons.error) return err(mapSupabaseError(lessons.error));
      const courseMap = new Map((courses.data ?? []).map((course) => [course.id, course]));
      const lessonMap = new Map((lessons.data ?? []).map((lesson) => [lesson.id, lesson.title]));
      const items = visibleRows.flatMap((row) => {
        const course = courseMap.get(row.course_id);
        return course ? [{ course: mapCourseSummaryRow(course, null, null), progress: mapCourseProgressRow(row), lastLessonTitle: row.last_lesson_id ? lessonMap.get(row.last_lesson_id) ?? null : null }] : [];
      });
      return ok({ items, hasMore: rows.length > 20, nextCursor: rows.length > 20 ? String(offset + 20) : null });
    } catch (caught) {
      if (this.isStale(epoch, signal)) return this.abortedResult();
      return err(mapSupabaseError(caught));
    }
  }

  async resolveLessonCourse(accountId: string, lessonId: string): Promise<Result<string>> {
    const clientResult = this.resolveClient();
    if (!clientResult.ok) return clientResult;
    const client = clientResult.data;
    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    try {
      const session = await client.auth.getSession();
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (session.error) return err(mapSupabaseError(session.error));
      if (!accountId || session.data.session?.user.id !== accountId || this.accountScope.getAccountId() !== accountId) {
        return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'error.authRequired', safeMessage: 'Dersi açmak için oturum açın.' }));
      }
      const lesson = await client.from('lessons').select('module_id').eq('id', lessonId).maybeSingle();
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (lesson.error) return err(mapSupabaseError(lesson.error));
      if (!lesson.data) return err(new AppError({ code: 'NOT_FOUND', messageKey: 'catalog.lessonNotFound', safeMessage: 'Ders bulunamadı.' }));
      const module = await client.from('course_modules').select('course_id').eq('id', lesson.data.module_id).maybeSingle();
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (module.error) return err(mapSupabaseError(module.error));
      if (!module.data) return err(new AppError({ code: 'NOT_FOUND', messageKey: 'catalog.courseNotFound', safeMessage: 'Dersin kursu bulunamadı.' }));
      return ok(module.data.course_id);
    } catch (caught) {
      if (this.isStale(epoch, signal)) return this.abortedResult();
      return err(mapSupabaseError(caught));
    }
  }

  async listCategories(): Promise<Result<readonly Category[]>> {
    const fetchNetwork = async (): Promise<Result<readonly Category[]>> => {
      const clientRes = this.resolveClient();
      if (!clientRes.ok) return clientRes;

      const epoch = this.accountScope.getEpoch();
      const signal = this.accountScope.getAbortSignal();

      try {
        const { data, error } = await clientRes.data
          .from('categories')
          .select('*')
          .order('position', { ascending: true });

        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (error) {
          const mapped = mapSupabaseError(error);
          logSafeError(mapped);
          return err(mapped);
        }

        return ok((data ?? []).map(mapCategoryRow));
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      }
    };

    if (!this.cacheEngine) {
      return fetchNetwork();
    }

    const res = await this.cacheEngine.fetch<readonly Category[]>({
      cacheKey: 'catalog:categories',
      userScope: 'public',
      entityId: 'categories',
      strategy: 'stale-while-revalidate',
      ttlMs: DEFAULT_CATALOG_TTL_MS,
      signal: this.accountScope.getAbortSignal(),
      fetcher: fetchNetwork,
    });
    return res.ok ? ok(res.data.data) : res;
  }

  async listCourses(
    query: CourseListQuery = {},
  ): Promise<Result<PaginatedResult<CourseSummary>>> {
    if (query.sort !== undefined && !ALLOWED_SORTS.has(query.sort)) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'catalog.invalidSort',
          safeMessage: 'Geçersiz sıralama seçeneği.',
          causeCode: 'INVALID_SORT_OPTION',
        }),
      );
    }

    const rawLimit = query.limit ?? DEFAULT_PAGE_LIMIT;
    const limit = Math.min(MAX_PAGE_LIMIT, Math.max(1, Math.trunc(rawLimit)));
    const offset = query.cursor ? Math.max(0, Number.parseInt(query.cursor, 10) || 0) : 0;

    const fetchNetwork = async (): Promise<Result<PaginatedResult<CourseSummary>>> => {
      const clientRes = this.resolveClient();
      if (!clientRes.ok) return clientRes;
      const client = clientRes.data;

      const epoch = this.accountScope.getEpoch();
      const signal = this.accountScope.getAbortSignal();

      try {
        const [categoriesResult, coursesResult] = await Promise.all([
          client.from('categories').select('*').order('position', { ascending: true }),
          client
            .from('courses')
            .select('*')
            .eq('published', true)
            .order('created_at', { ascending: false }),
        ]);

        if (this.isStale(epoch, signal)) return this.abortedResult();

        if (categoriesResult.error) {
          const mapped = mapSupabaseError(categoriesResult.error);
          logSafeError(mapped);
          return err(mapped);
        }
        if (coursesResult.error) {
          const mapped = mapSupabaseError(coursesResult.error);
          logSafeError(mapped);
          return err(mapped);
        }

        const categories = (categoriesResult.data ?? []).map(mapCategoryRow);
        const categoryById = new Map<string, Category>();
        const categoryBySlug = new Map<string, Category>();
        for (const cat of categories) {
          categoryById.set(cat.id, cat);
          categoryBySlug.set(cat.slug, cat);
        }

        const publishedRows = (coursesResult.data ?? []).filter((row) => row.published === true);
        const courseIds = publishedRows.map((r) => r.id);

        const statsMap = new Map<string, { module_count: number; lesson_count: number }>();
        if (courseIds.length > 0) {
          const { data: statsData } = await client
            .from('course_stats')
            .select('course_id, module_count, lesson_count')
            .in('course_id', courseIds);
          if (this.isStale(epoch, signal)) return this.abortedResult();
          for (const stat of statsData ?? []) {
            statsMap.set(stat.course_id, {
              module_count: stat.module_count,
              lesson_count: stat.lesson_count,
            });
          }
        }

        let resolvedCategoryId: string | null = null;
        if (query.category) {
          const matchedCat =
            categoryById.get(query.category) ?? categoryBySlug.get(query.category) ?? null;
          if (!matchedCat) {
            return ok({ items: [], nextCursor: null, hasMore: false });
          }
          resolvedCategoryId = matchedCat.id;
        }

        let items = publishedRows.map((row) =>
          mapCourseSummaryRow(
            row,
            row.category_id ? (categoryById.get(row.category_id) ?? null) : null,
            statsMap.get(row.id) ?? null,
          ),
        );

        if (resolvedCategoryId !== null) {
          items = items.filter((item) => item.categoryId === resolvedCategoryId);
        }

        if (query.difficulty) {
          items = items.filter((item) => item.difficulty === query.difficulty);
        }

        if (query.query && query.query.trim().length > 0) {
          const q = query.query;
          items = items.filter(
            (item) =>
              matchesTurkishSearch(item.title, q) ||
              matchesTurkishSearch(item.subtitle, q) ||
              matchesTurkishSearch(item.description, q) ||
              item.skills.some((skill) => matchesTurkishSearch(skill, q)),
          );
        }

        const sortBy: CourseSortOption = query.sort ?? 'newest';
        if (sortBy === 'title') {
          items.sort((a, b) => a.title.localeCompare(b.title, 'tr-TR'));
        } else if (sortBy === 'duration') {
          items.sort((a, b) => {
            if (a.estimatedMinutes === null && b.estimatedMinutes === null) return 0;
            if (a.estimatedMinutes === null) return 1;
            if (b.estimatedMinutes === null) return -1;
            return a.estimatedMinutes - b.estimatedMinutes;
          });
        } else {
          items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        }

        const pageItems = items.slice(offset, offset + limit);
        const hasMore = offset + limit < items.length;
        const nextCursor = hasMore ? String(offset + limit) : null;

        return ok({
          items: pageItems,
          nextCursor,
          hasMore,
        });
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      }
    };

    if (!this.cacheEngine) {
      return fetchNetwork();
    }

    const cacheKey = `catalog:courses:${JSON.stringify({
      q: query.query ?? '',
      c: query.category ?? '',
      d: query.difficulty ?? '',
      s: query.sort ?? 'newest',
      o: offset,
      l: limit,
    })}`;

    const res = await this.cacheEngine.fetch<PaginatedResult<CourseSummary>>({
      cacheKey,
      userScope: 'public',
      entityId: 'courses',
      strategy: 'stale-while-revalidate',
      ttlMs: DEFAULT_CATALOG_TTL_MS,
      signal: this.accountScope.getAbortSignal(),
      fetcher: fetchNetwork,
    });
    return res.ok ? ok(res.data.data) : res;
  }

  async getCourse(courseIdOrSlug: string): Promise<Result<CourseDetail>> {
    if (!courseIdOrSlug.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'catalog.courseIdRequired',
          safeMessage: 'Kurs kimliği gereklidir.',
          causeCode: 'COURSE_ID_EMPTY',
        }),
      );
    }

    const fetchNetwork = async (): Promise<Result<CourseDetail>> => {
      const clientRes = this.resolveClient();
      if (!clientRes.ok) return clientRes;
      const client = clientRes.data;

      const epoch = this.accountScope.getEpoch();
      const signal = this.accountScope.getAbortSignal();

      try {
        const { data: courseById, error: idError } = await client
          .from('courses')
          .select('*')
          .eq('id', courseIdOrSlug)
          .maybeSingle();

        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (idError) {
          const mapped = mapSupabaseError(idError);
          logSafeError(mapped);
          return err(mapped);
        }

        let courseRow = courseById;
        if (!courseRow) {
          const { data: courseBySlug, error: slugError } = await client
            .from('courses')
            .select('*')
            .eq('slug', courseIdOrSlug)
            .maybeSingle();
          if (this.isStale(epoch, signal)) return this.abortedResult();
          if (slugError) {
            const mapped = mapSupabaseError(slugError);
            logSafeError(mapped);
            return err(mapped);
          }
          courseRow = courseBySlug;
        }

        if (!courseRow || !courseRow.published) {
          return err(
            new AppError({
              code: 'NOT_FOUND',
              messageKey: 'catalog.courseNotFound',
              safeMessage: 'Kurs bulunamadı veya henüz yayında değil.',
              causeCode: 'course_not_found',
            }),
          );
        }

        const [categoryRes, statsRes, modulesRes, sessionRes] = await Promise.all([
          courseRow.category_id
            ? client.from('categories').select('*').eq('id', courseRow.category_id).maybeSingle()
            : Promise.resolve({ data: null, error: null }),
          this.sharedContract ? Promise.resolve({ data: null, error: null }) : client
            .from('course_stats')
            .select('course_id, module_count, lesson_count')
            .eq('course_id', courseRow.id)
            .maybeSingle(),
          client
            .from('course_modules')
            .select('*')
            .eq('course_id', courseRow.id)
            .order('position', { ascending: true }),
          client.auth ? client.auth.getSession() : Promise.resolve({ data: { session: null } }),
        ]);

        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (this.sharedContract) {
          const error = categoryRes.error ?? modulesRes.error ?? ('error' in sessionRes ? sessionRes.error : null);
          if (error) throw error;
        }

        const moduleRows = modulesRes.data ?? [];
        const moduleIds = moduleRows.map((m) => m.id);
        let lessonRows: Tables<'lessons'>[] = [];
        if (moduleIds.length > 0) {
          const { data: lData, error: lessonError } = await client
            .from('lessons')
            .select('*')
            .in('module_id', moduleIds)
            .order('position', { ascending: true });
          if (this.isStale(epoch, signal)) return this.abortedResult();
          if (this.sharedContract && lessonError) throw lessonError;
          lessonRows = lData ?? [];
        }

        const lessonsByModule = new Map<string, LessonSummary[]>();
        for (const lRow of lessonRows) {
          const list = lessonsByModule.get(lRow.module_id) ?? [];
          list.push(mapLessonSummaryRow(lRow));
          lessonsByModule.set(lRow.module_id, list);
        }

        const modules = moduleRows.map((mRow) => ({
          ...mapModuleRow(mRow),
          lessons: lessonsByModule.get(mRow.id) ?? [],
        }));

        let enrollment: Enrollment | null = null;
        let progress: CourseProgress | null = null;
        let completedLessonIds: LessonId[] = [];
        let bookmarked = false;

        const userId = sessionRes.data.session?.user.id ?? null;
        if (userId) {
          const [enrollRes, progressRes, completedRes, savedRes] = await Promise.all([
            client
              .from('enrollments')
              .select('*')
              .eq('profile_id', userId)
              .eq('course_id', courseRow.id)
              .maybeSingle(),
            client
              .from('course_progress')
              .select('*')
              .eq('profile_id', userId)
              .eq('course_id', courseRow.id)
              .maybeSingle(),
            client
              .from('lesson_progress')
              .select('lesson_id')
              .eq('profile_id', userId)
              .eq('course_id', courseRow.id)
              .eq('status', 'completed'),
            this.sharedContract
              ? sharedLearningClient(client).from('course_bookmarks').select('course_id')
                .eq('profile_id', userId).eq('course_id', courseRow.id).abortSignal(signal).maybeSingle()
              : client
              .from('saved_items')
              .select('id, deleted_at')
              .eq('profile_id', userId)
              .eq('item_type', 'course')
              .eq('item_id', courseRow.id)
              .maybeSingle(),
          ]);

          if (this.isStale(epoch, signal)) return this.abortedResult();
          if (this.sharedContract) {
            const error = enrollRes.error ?? progressRes.error ?? completedRes.error ?? savedRes.error;
            if (error) throw error;
          }
          if (enrollRes.data) enrollment = mapEnrollmentRow(enrollRes.data);
          if (progressRes.data) progress = mapCourseProgressRow(progressRes.data);
          completedLessonIds = (completedRes.data ?? []).map((r) => r.lesson_id);
          bookmarked = Boolean(savedRes.data && (!('deleted_at' in savedRes.data) || savedRes.data.deleted_at === null));
        }

        const category = categoryRes.data ? mapCategoryRow(categoryRes.data) : null;
        const stats = statsRes.data
          ? {
              module_count: statsRes.data.module_count,
              lesson_count: statsRes.data.lesson_count,
            }
          : this.sharedContract ? { module_count: modules.length, lesson_count: lessonRows.length } : null;

        return ok({
          course: mapCourseSummaryRow(courseRow, category, stats),
          outcomes: asStringArray(courseRow.outcomes_json),
          prerequisites: asStringArray(courseRow.prerequisites_json),
          targetAudience: courseRow.target_audience ?? null,
          instructorName: courseRow.instructor_name ?? null,
          instructorTitle: courseRow.instructor_title ?? null,
          modules,
          enrollment,
          progress,
          completedLessonIds,
          bookmarked,
        });
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      }
    };

    const readL4Fallback = async (): Promise<Result<CourseDetail> | null> => {
      const activeAccountId = this.accountScope.getAccountId();
      if (!this.packageManager || !activeAccountId) {
        return null;
      }
      const pkgRes = await this.packageManager.readCourseDetail(activeAccountId, courseIdOrSlug);
      return pkgRes.ok ? pkgRes : null;
    };

    if (!this.cacheEngine) {
      const netRes = await fetchNetwork();
      if (!netRes.ok && netRes.error.code === 'NETWORK') {
        const l4 = await readL4Fallback();
        if (l4) return l4;
      }
      return netRes;
    }

    const res = await this.cacheEngine.fetch<CourseDetail>({
      cacheKey: `catalog:course:${courseIdOrSlug}`,
      userScope: this.getPrivateCacheScope(),
      entityId: courseIdOrSlug,
      strategy: 'network-first',
      ttlMs: DEFAULT_CURRICULUM_TTL_MS,
      signal: this.accountScope.getAbortSignal(),
      fetcher: fetchNetwork,
      readOfflineFallback: readL4Fallback,
    });
    return res.ok ? ok(res.data.data) : res;
  }

  async getLesson(courseId: CourseId, lessonId: LessonId): Promise<Result<LessonDetail>> {
    if (!courseId.trim() || !lessonId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'catalog.lessonIdRequired',
          safeMessage: 'Kurs ve ders kimliği gereklidir.',
          causeCode: 'LESSON_ID_EMPTY',
        }),
      );
    }

    const readL4Fallback = async (): Promise<Result<LessonDetail> | null> => {
      const activeAccountId = this.accountScope.getAccountId();
      if (!this.packageManager || !activeAccountId) {
        return null;
      }
      const pkgRes = await this.packageManager.readLessonDetail(activeAccountId, courseId, lessonId);
      return pkgRes.ok ? pkgRes : null;
    };

    const fetchNetwork = async (): Promise<Result<LessonDetail>> => {
      const courseDetailRes = await this.getCourse(courseId);
      if (!courseDetailRes.ok) {
        return courseDetailRes;
      }

      const courseDetail = courseDetailRes.data;
      const orderedLessons: { module: CourseModule; lesson: LessonSummary }[] = [];
      for (const mod of courseDetail.modules) {
        for (const lesson of mod.lessons) {
          orderedLessons.push({ module: mod, lesson });
        }
      }

      const targetIndex = orderedLessons.findIndex((entry) => entry.lesson.id === lessonId);
      if (targetIndex === -1) {
        return err(
          new AppError({
            code: 'NOT_FOUND',
            messageKey: 'catalog.lessonNotFound',
            safeMessage: 'Ders bu kursta bulunamadı.',
            causeCode: 'lesson_not_found',
          }),
        );
      }

      const target = orderedLessons[targetIndex]!;
      if (this.sharedContract && !courseDetail.enrollment) {
        return err(new AppError({
          code: 'FORBIDDEN', messageKey: 'catalog.enrollmentRequired', safeMessage: 'Dersi açmak için kursa kaydolun.',
        }));
      }
      const prevEntry = targetIndex > 0 ? orderedLessons[targetIndex - 1]! : null;
      const nextEntry =
        targetIndex < orderedLessons.length - 1 ? orderedLessons[targetIndex + 1]! : null;

      const clientRes = this.resolveClient();
      if (!clientRes.ok) return clientRes;
      const client = clientRes.data;

      const epoch = this.accountScope.getEpoch();
      const signal = this.accountScope.getAbortSignal();

      try {
        const [blocksRes, assetsRes, quizRes, sessionRes] = await Promise.all([
          client
            .from('lesson_blocks')
            .select('*')
            .eq('lesson_id', lessonId)
            .order('position', { ascending: true }),
          client.from('lesson_assets').select('*').eq('lesson_id', lessonId),
          client.from('quizzes').select('*').eq('lesson_id', lessonId).maybeSingle(),
          client.auth ? client.auth.getSession() : Promise.resolve({ data: { session: null } }),
        ]);

        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (this.sharedContract) {
          const error = blocksRes.error ?? assetsRes.error ?? quizRes.error ?? ('error' in sessionRes ? sessionRes.error : null);
          if (error) throw error;
          if (sessionRes.data.session?.user.id !== courseDetail.enrollment?.profileId) return this.abortedResult();
        }

        let lessonProgress: LessonProgress | null = null;
        const userId = sessionRes.data.session?.user.id ?? null;
        if (userId) {
          const { data: progData, error: progressError } = await client
            .from('lesson_progress')
            .select('*')
            .eq('profile_id', userId)
            .eq('lesson_id', lessonId)
            .maybeSingle();
          if (this.isStale(epoch, signal)) return this.abortedResult();
          if (this.sharedContract && progressError) throw progressError;
          if (progData) {
            lessonProgress = mapLessonProgressRow(progData);
          }
        }

        return ok({
          course: courseDetail.course,
          module: target.module,
          lesson: target.lesson,
          blocks: (blocksRes.data ?? []).map(mapLessonBlockRow),
          assets: (assetsRes.data ?? []).map(mapLessonAssetRow),
          progress: lessonProgress,
          enrollment: courseDetail.enrollment,
          quiz: quizRes.data ? mapQuizSummaryRow(quizRes.data) : null,
          previousLesson: prevEntry
            ? { id: prevEntry.lesson.id, title: prevEntry.lesson.title }
            : null,
          nextLesson: nextEntry
            ? { id: nextEntry.lesson.id, title: nextEntry.lesson.title }
            : null,
        });
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      }
    };

    if (!this.cacheEngine) {
      const netRes = await fetchNetwork();
      if (!netRes.ok && netRes.error.code === 'NETWORK') {
        const l4 = await readL4Fallback();
        if (l4) return l4;
      }
      return netRes;
    }

    const res = await this.cacheEngine.fetch<LessonDetail>({
      cacheKey: `catalog:lesson:${courseId}:${lessonId}`,
      userScope: this.getPrivateCacheScope(),
      entityId: lessonId,
      strategy: 'network-first',
      ttlMs: DEFAULT_CURRICULUM_TTL_MS,
      signal: this.accountScope.getAbortSignal(),
      fetcher: fetchNetwork,
      readOfflineFallback: readL4Fallback,
    });
    return res.ok ? ok(res.data.data) : res;
  }

  /**
   * Idempotent course enrollment using server-side `enroll_in_course_v2` RPC.
   * Deduplicates concurrent/repeated retries sharing the same `operationId` and
   * rejects payload mismatches (`operationId` reused with a different `courseId`).
   */
  async enroll(input: {
    readonly courseId: CourseId;
    readonly operationId: OperationId;
  }): Promise<Result<Enrollment>> {
    if (!input.courseId.trim() || !input.operationId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'enrollment.invalidInput',
          safeMessage: 'Kayıt işlemi için kurs ve işlem kimliği gereklidir.',
          causeCode: 'ENROLL_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const accountId = this.accountScope.getAccountId() ?? 'anonymous';
    const dedupKey = `${accountId}::${input.operationId}`;
    const payloadHash = sha256Hex(`enroll:${input.courseId}`);

    const completed = this.completedEnrollments.get(dedupKey);
    if (completed) {
      if (completed.payloadHash !== payloadHash) {
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'learning.operationConflict',
            safeMessage: 'Aynı işlem anahtarı farklı bir kursla tekrar kullanılamaz.',
            retryable: false,
            causeCode: 'operation_payload_conflict',
          }),
        );
      }
      return ok(completed.data);
    }

    const inFlight = this.inFlightEnrollments.get(dedupKey);
    if (inFlight) {
      if (inFlight.payloadHash !== payloadHash) {
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'learning.operationConflict',
            safeMessage: 'Aynı işlem anahtarı farklı bir kursla tekrar kullanılamaz.',
            retryable: false,
            causeCode: 'operation_payload_conflict',
          }),
        );
      }
      return inFlight.promise;
    }

    const promise = (async (): Promise<Result<Enrollment>> => {
      try {
        const { data: sessionData } = await client.auth.getSession();
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (!sessionData.session) {
          return err(
            new AppError({
              code: 'AUTH_REQUIRED',
              messageKey: 'error.authRequired',
              safeMessage: 'Kursa kayıt olmak için oturum açmanız gerekiyor.',
              causeCode: '28000',
            }),
          );
        }

        if (this.sharedContract) {
          const row = await enrollSharedCourse(client, sessionData.session.user.id, input.courseId, signal);
          if (this.isStale(epoch, signal)) return this.abortedResult();
          const enrollment = mapEnrollmentRow(row);
          this.completedEnrollments.set(dedupKey, { payloadHash, data: enrollment });
          return ok(enrollment);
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

        const enrollment = mapEnrollmentRow(data);
        this.completedEnrollments.set(dedupKey, { payloadHash, data: enrollment });
        return ok(enrollment);
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      } finally {
        this.inFlightEnrollments.delete(dedupKey);
      }
    })();

    this.inFlightEnrollments.set(dedupKey, { payloadHash, promise });
    return promise;
  }
}
