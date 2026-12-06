import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/config/env';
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
  QuizId,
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

const COURSE_COVERS_BUCKET = 'course-covers';

function courseCoverUrl(coverKey: string | null | undefined): string | null {
  if (!coverKey) return null;
  const base = env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  if (!base) return null;
  return `${base}/storage/v1/object/public/${COURSE_COVERS_BUCKET}/${coverKey}`;
}

const ALLOWED_SORTS: ReadonlySet<CourseSortOption> = new Set(['newest', 'duration', 'title', 'liked']);
const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 50;

export interface LearnerCourseEntry {
  readonly course: CourseSummary;
  readonly progress: CourseProgress;
  readonly lastLessonTitle: string | null;
}

export interface SupabaseCatalogRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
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
    coverUrl: courseCoverUrl(row.cover_key),
    difficulty: row.difficulty as never,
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
    status: row.status as never,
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
    type: row.type as never,
    estimatedMinutes: row.estimated_minutes ?? null,
    objective: row.objective ?? null,
    blocksVersion: row.blocks_version,
    completionRule: row.completion_rule as never,
    preview: row.preview,
    position: row.position,
    xpReward: row.xp_reward,
  };
}

export function mapLessonBlockRow(row: Tables<'lesson_blocks'>): LessonBlock {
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
        type: row.type as never,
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
    case 'key_concept':
    case 'warning':
      return {
        ...base,
        type: row.type,
        title: typeof payload.title === 'string' ? payload.title : null,
        text: typeof payload.text === 'string' ? payload.text : '',
      };
    case 'quote':
      return {
        ...base,
        type: 'quote',
        text: typeof payload.text === 'string' ? payload.text : '',
        author: typeof payload.author === 'string' ? payload.author : null,
      };
    case 'quiz_link':
      return {
        ...base,
        type: 'quiz_link',
        quizId: (typeof payload.quizId === 'string' ? payload.quizId : '') as QuizId,
        title: typeof payload.title === 'string' ? payload.title : null,
        description: typeof payload.description === 'string' ? payload.description : null,
      };
    case 'table': {
      const rows = Array.isArray(payload.rows)
        ? payload.rows.filter(Array.isArray).map((cells) => asStringArray(cells as Json))
        : [];
      return {
        ...base,
        type: 'table',
        headers: asStringArray(payload.headers as Json),
        rows,
        caption: typeof payload.caption === 'string' ? payload.caption : null,
      };
    }
    case 'expandable':
      return {
        ...base,
        type: 'expandable',
        title: typeof payload.title === 'string' ? payload.title : '',
        text: typeof payload.text === 'string' ? payload.text : '',
      };
    case 'term':
      return {
        ...base,
        type: 'term',
        term: typeof payload.term === 'string' ? payload.term : '',
        definition: typeof payload.definition === 'string' ? payload.definition : '',
      };
    case 'knowledge_check': {
      const options = Array.isArray(payload.options)
        ? payload.options.map(asRecord).filter((option) => typeof option.label === 'string')
          .map((option) => ({ label: String(option.label), correct: option.correct === true }))
        : [];
      return {
        ...base,
        type: 'knowledge_check',
        question: typeof payload.question === 'string' ? payload.question : '',
        options,
        explanation: typeof payload.explanation === 'string' ? payload.explanation : null,
      };
    }
    case 'predict':
      return {
        ...base,
        type: 'predict',
        code: typeof payload.code === 'string' ? payload.code : '',
        language: typeof payload.language === 'string' ? payload.language : 'text',
        expectedOutput: typeof payload.expectedOutput === 'string' ? payload.expectedOutput : '',
        explanation: typeof payload.explanation === 'string' ? payload.explanation : null,
      };
    case 'summary':
      return { ...base, type: 'summary', points: asStringArray(payload.points as Json) };
    case 'references': {
      const items = Array.isArray(payload.items)
        ? payload.items.map(asRecord).filter((item) => typeof item.title === 'string' && typeof item.url === 'string')
          .map((item) => ({ title: String(item.title), url: String(item.url) }))
        : [];
      return { ...base, type: 'references', items };
    }
    case 'comparison': {
      const rows = Array.isArray(payload.rows)
        ? payload.rows.map(asRecord).filter((item) => typeof item.label === 'string')
          .map((item) => ({ label: String(item.label), left: String(item.left ?? ''), right: String(item.right ?? '') }))
        : [];
      return {
        ...base,
        type: 'comparison',
        leftTitle: typeof payload.leftTitle === 'string' ? payload.leftTitle : '',
        rightTitle: typeof payload.rightTitle === 'string' ? payload.rightTitle : '',
        rows,
      };
    }
    case 'steps': {
      const steps = Array.isArray(payload.steps)
        ? payload.steps.map(asRecord).filter((step) => typeof step.title === 'string')
          .map((step) => ({ title: String(step.title), description: String(step.description ?? '') }))
        : [];
      return { ...base, type: 'steps', steps };
    }
    case 'flashcards': {
      const cards = Array.isArray(payload.cards)
        ? payload.cards.map(asRecord).filter((card) => typeof card.front === 'string' && typeof card.back === 'string')
          .map((card, index) => ({ id: typeof card.id === 'string' ? card.id : `${row.id}-card-${index}`, front: String(card.front), back: String(card.back) }))
        : [];
      return { ...base, type: 'flashcards', cards };
    }
    case 'practice':
      return {
        ...base,
        type: 'practice',
        objective: typeof payload.objective === 'string' ? payload.objective : '',
        requirements: asStringArray(payload.requirements as Json),
        deliverables: asStringArray(payload.deliverables as Json),
      };
    case 'youtube':
      return {
        ...base,
        type: 'youtube',
        videoId: typeof payload.videoId === 'string' ? payload.videoId : '',
        title: typeof payload.title === 'string' ? payload.title : null,
      };
    case 'resource':
      return {
        ...base,
        type: 'resource',
        title: typeof payload.title === 'string' ? payload.title : '',
        uri: typeof payload.uri === 'string' ? payload.uri : '',
        description: typeof payload.description === 'string' ? payload.description : null,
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

const LESSON_COURSE_MEMO_MS = 15_000;
const LESSON_COURSE_MEMO_LIMIT = 12;
/**
 * Shared across repository instances: Course Detail and Lesson screens can resolve
 * different default repositories. Without a process-wide entry the exact same
 * enrollments/course_progress/lesson_progress/course_bookmarks reads were issued
 * once by Course Detail and again by the reader.
 */
interface LessonCourseMemoEntry {
  readonly at: number;
  readonly accountId: string;
  readonly epoch: number;
  readonly generation: number;
  readonly result: Result<CourseDetail>;
}
const lessonCourseContextMemo = new Map<string, LessonCourseMemoEntry>();
const lessonCourseInFlight = new Map<string, { readonly generation: number; readonly promise: Promise<Result<CourseDetail>> }>();
let lessonCourseGeneration = 0;

function lessonCourseKey(accountId: string, epoch: number, courseId: string): string {
  return `${accountId}::${epoch}::${courseId}`;
}

/** Called after mutations that change course detail (enroll, progress, bookmark). */
export function invalidateLessonCourseContext(courseId?: string): void {
  lessonCourseGeneration += 1;
  for (const key of [...lessonCourseContextMemo.keys()]) {
    if (!courseId || key.endsWith(`::${courseId}`)) lessonCourseContextMemo.delete(key);
  }
  for (const key of [...lessonCourseInFlight.keys()]) {
    if (!courseId || key.endsWith(`::${courseId}`)) lessonCourseInFlight.delete(key);
  }
}

/** Called on logout/account switch so no private course context survives the session. */
export function clearLessonCourseContextCache(): void {
  lessonCourseGeneration += 1;
  lessonCourseContextMemo.clear();
  lessonCourseInFlight.clear();
}

/**
 * Supabase-backed CatalogRepository + idempotent enrollment.
 * Enforces published-only visibility, Turkish search, allowlisted sorting,
 * cursor pagination, stale-response guards, and null metadata fidelity.
 */
export class SupabaseCatalogRepository implements CatalogRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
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
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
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

  private rememberLessonCourseContext(
    courseId: string,
    detail: CourseDetail,
    context: { accountId: string; epoch: number; generation: number },
  ): void {
    if (
      context.accountId !== this.accountScope.getAccountId() ||
      context.epoch !== this.accountScope.getEpoch() ||
      context.generation !== lessonCourseGeneration
    ) return;
    const key = lessonCourseKey(context.accountId, context.epoch, courseId);
    lessonCourseContextMemo.delete(key);
    if (lessonCourseContextMemo.size >= LESSON_COURSE_MEMO_LIMIT) {
      const oldest = lessonCourseContextMemo.keys().next().value;
      if (oldest !== undefined) lessonCourseContextMemo.delete(oldest);
    }
    lessonCourseContextMemo.set(key, {
      at: Date.now(),
      accountId: context.accountId,
      epoch: context.epoch,
      generation: context.generation,
      result: ok(detail),
    });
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

      // Enrollments are the source of truth: a course must appear even before any
      // lesson progress row exists (0% progress, next lesson = first curriculum lesson).
      const enrollmentRes = await client
        .from('enrollments')
        .select('id,profile_id,course_id,enrolled_at,completed_at')
        .eq('profile_id', accountId)
        .order('enrolled_at', { ascending: false });
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (enrollmentRes.error) return err(mapSupabaseError(enrollmentRes.error));
      const enrollments = enrollmentRes.data ?? [];
      if (!enrollments.length) return ok({ items: [], nextCursor: null, hasMore: false });

      const courseIds = [...new Set(enrollments.map((row) => row.course_id))];
      const [coursesRes, progressRes] = await Promise.all([
        client.from('courses').select('*').in('id', courseIds).eq('published', true),
        client.from('course_progress').select('*').eq('profile_id', accountId).in('course_id', courseIds),
      ]);
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (coursesRes.error) return err(mapSupabaseError(coursesRes.error));
      if (progressRes.error) return err(mapSupabaseError(progressRes.error));
      const courseMap = new Map((coursesRes.data ?? []).map((course) => [course.id, course]));
      const progressMap = new Map((progressRes.data ?? []).map((row) => [row.course_id, row]));

      const lastLessonIds = [...new Set((progressRes.data ?? [])
        .map((row) => row.last_lesson_id)
        .filter((id): id is string => Boolean(id)))];
      const lastLessonsRes = lastLessonIds.length
        ? await client.from('lessons').select('id,title').in('id', lastLessonIds)
        : { data: [] as { id: string; title: string }[], error: null };
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (lastLessonsRes.error) return err(mapSupabaseError(lastLessonsRes.error));
      const lastLessonTitleMap = new Map((lastLessonsRes.data ?? []).map((lesson) => [lesson.id, lesson.title]));

      // First curriculum lesson per course, used when progress has no last lesson yet.
      const firstLessonMap = new Map<string, { id: string; title: string }>();
      const modulesRes = await client
        .from('course_modules')
        .select('id,course_id,position')
        .in('course_id', courseIds)
        .order('position', { ascending: true });
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (modulesRes.error) return err(mapSupabaseError(modulesRes.error));
      const modules = modulesRes.data ?? [];
      if (modules.length) {
        const lessonsRes = await client
          .from('lessons')
          .select('id,module_id,title,position')
          .in('module_id', modules.map((module) => module.id))
          .order('position', { ascending: true });
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (lessonsRes.error) return err(mapSupabaseError(lessonsRes.error));
        const lessonByModule = new Map<string, { id: string; title: string }>();
        for (const lesson of lessonsRes.data ?? []) {
          if (!lessonByModule.has(lesson.module_id)) {
            lessonByModule.set(lesson.module_id, { id: lesson.id, title: lesson.title });
          }
        }
        for (const module of modules) {
          const lesson = lessonByModule.get(module.id);
          if (lesson && !firstLessonMap.has(module.course_id)) {
            firstLessonMap.set(module.course_id, lesson);
          }
        }
      }

      const entries: { entry: LearnerCourseEntry; activity: string }[] = [];
      for (const enrollment of enrollments) {
        const course = courseMap.get(enrollment.course_id);
        if (!course) continue;
        const progressRow = progressMap.get(enrollment.course_id);
        const firstLesson = firstLessonMap.get(enrollment.course_id);
        const baseProgress: CourseProgress = progressRow
          ? mapCourseProgressRow(progressRow)
          : {
              id: `pending-${enrollment.course_id}`,
              profileId: accountId,
              courseId: enrollment.course_id,
              percent: 0,
              completedLessons: 0,
              totalLessons: 0,
              completedModules: 0,
              totalModules: 0,
              lastLessonId: null,
              lastActivityAt: null,
              completedAt: null,
            };
        const lastLessonId = baseProgress.lastLessonId ?? firstLesson?.id ?? null;
        const progress: CourseProgress = { ...baseProgress, lastLessonId };
        const isCompleted = Boolean(progress.completedAt);
        if (isCompleted !== completed) continue;
        const lastLessonTitle = lastLessonId
          ? (lastLessonTitleMap.get(lastLessonId) ?? firstLesson?.title ?? null)
          : null;
        entries.push({
          activity: progress.lastActivityAt ?? enrollment.enrolled_at,
          entry: { course: mapCourseSummaryRow(course, null, null), progress, lastLessonTitle },
        });
      }

      entries.sort((a, b) => (a.activity < b.activity ? 1 : a.activity > b.activity ? -1 : 0));
      const pageItems = entries.slice(offset, offset + DEFAULT_PAGE_LIMIT);
      const hasMore = entries.length > offset + DEFAULT_PAGE_LIMIT;
      return ok({
        items: pageItems.map((item) => item.entry),
        hasMore,
        nextCursor: hasMore ? String(offset + DEFAULT_PAGE_LIMIT) : null,
      });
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

    return fetchNetwork();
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
        const [categoriesResult, coursesResult, likeCountsResult] = await Promise.all([
          client.from('categories').select('*').order('position', { ascending: true }),
          client
            .from('courses')
            .select('*')
            .eq('published', true)
            .order('created_at', { ascending: false }),
          query.sort === 'liked'
            ? client.from('course_like_counts').select('course_id,like_count')
            : Promise.resolve({ data: [], error: null }),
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
        if (likeCountsResult.error) {
          const mapped = mapSupabaseError(likeCountsResult.error);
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

        const statsMap = new Map<string, { module_count: number; lesson_count: number }>();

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
        if (sortBy === 'liked') {
          const likeMap = new Map(
            ((likeCountsResult.data ?? []) as { course_id: string; like_count: number }[])
              .map((row) => [row.course_id, Number(row.like_count) || 0]),
          );
          items.sort((a, b) => {
            const delta = (likeMap.get(b.id) ?? 0) - (likeMap.get(a.id) ?? 0);
            if (delta !== 0) return delta;
            const published = b.createdAt.localeCompare(a.createdAt);
            return published !== 0 ? published : a.id.localeCompare(b.id);
          });
        } else if (sortBy === 'title') {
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

    return fetchNetwork();
  }

  /**
   * Deduplicates concurrent course-context reads across repository instances.
   * Course Detail can still be fetching while the reader opens the first lesson;
   * both callers must await the same request instead of issuing it twice.
   */
  async getCourse(courseIdOrSlug: string): Promise<Result<CourseDetail>> {
    const accountId = this.accountScope.getAccountId();
    const epoch = this.accountScope.getEpoch();
    const generation = lessonCourseGeneration;
    const key = accountId ? lessonCourseKey(accountId, epoch, courseIdOrSlug) : null;
    if (key) {
      const existing = lessonCourseInFlight.get(key);
      if (existing && existing.generation === generation) return existing.promise;
    }
    const context = accountId ? { accountId, epoch, generation } : undefined;
    const promise = this.loadCourse(courseIdOrSlug, context);
    if (key) {
      const entry = { generation, promise };
      lessonCourseInFlight.set(key, entry);
      void promise.then(
        () => { if (lessonCourseInFlight.get(key) === entry) lessonCourseInFlight.delete(key); },
        () => { if (lessonCourseInFlight.get(key) === entry) lessonCourseInFlight.delete(key); },
      );
    }
    return promise;
  }

  private async loadCourse(
    courseIdOrSlug: string,
    memoContext?: { accountId: string; epoch: number; generation: number },
  ): Promise<Result<CourseDetail>> {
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

        const [categoryRes, modulesRes, sessionRes] = await Promise.all([
          courseRow.category_id
            ? client.from('categories').select('*').eq('id', courseRow.category_id).maybeSingle()
            : Promise.resolve({ data: null, error: null }),
          client
            .from('course_modules')
            .select('*')
            .eq('course_id', courseRow.id)
            .order('position', { ascending: true }),
          client.auth ? client.auth.getSession() : Promise.resolve({ data: { session: null } }),
        ]);

        if (this.isStale(epoch, signal)) return this.abortedResult();
        {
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
          if (lessonError) throw lessonError;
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
            sharedLearningClient(client).from('course_bookmarks').select('course_id')
              .eq('profile_id', userId).eq('course_id', courseRow.id).abortSignal(signal).maybeSingle(),
          ]);

          if (this.isStale(epoch, signal)) return this.abortedResult();
          {
            const error = enrollRes.error ?? progressRes.error ?? completedRes.error ?? savedRes.error;
            if (error) throw error;
          }
          if (enrollRes.data) enrollment = mapEnrollmentRow(enrollRes.data);
          if (progressRes.data) progress = mapCourseProgressRow(progressRes.data);
          completedLessonIds = (completedRes.data ?? []).map((r) => r.lesson_id);
          bookmarked = Boolean(savedRes.data);
        }

        const category = categoryRes.data ? mapCategoryRow(categoryRes.data) : null;
        const stats = { module_count: modules.length, lesson_count: lessonRows.length };
        const detail: CourseDetail = {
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
        };
        if (memoContext) this.rememberLessonCourseContext(courseRow.id, detail, memoContext);
        return ok(detail);
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      }
    };

    return fetchNetwork();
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

    const fetchNetwork = async (): Promise<Result<LessonDetail>> => {
      const accountId = this.accountScope.getAccountId() ?? 'anonymous';
      const contextEpoch = this.accountScope.getEpoch();
      const generation = lessonCourseGeneration;
      const memoKey = lessonCourseKey(accountId, contextEpoch, courseId);
      const memo = lessonCourseContextMemo.get(memoKey);
      const memoFresh = Boolean(
        memo &&
        memo.accountId === accountId &&
        memo.epoch === contextEpoch &&
        memo.generation === generation &&
        Date.now() - memo.at < LESSON_COURSE_MEMO_MS,
      );
      const inFlight = lessonCourseInFlight.get(memoKey);
      const reusableInFlight = inFlight && inFlight.generation === generation ? inFlight.promise : undefined;
      const courseDetailRes = memoFresh && memo
        ? memo.result
        : await (reusableInFlight ?? this.getCourse(courseId));
      if (!courseDetailRes.ok) return courseDetailRes;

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
      if (!courseDetail.enrollment) {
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
        {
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
          if (progressError) throw progressError;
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

    return fetchNetwork();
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

        const row = await enrollSharedCourse(client, sessionData.session.user.id, input.courseId, signal);
        if (this.isStale(epoch, signal)) return this.abortedResult();
        const enrollment = mapEnrollmentRow(row);
        this.completedEnrollments.set(dedupKey, { payloadHash, data: enrollment });
        invalidateLessonCourseContext(input.courseId);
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
