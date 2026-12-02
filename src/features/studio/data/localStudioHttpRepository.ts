import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { CourseId, CourseSummary, StudioCourseDraft } from '@/contracts/models';
import { SupabaseStudioRepository } from './supabaseStudioRepository';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface LocalStudioMaterial {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly description: string | null;
}

export interface LocalStudioQuizSummary {
  readonly id: string;
  readonly title: string;
  readonly passPercent: number;
  readonly questionCount: number;
}

export interface LocalStudioLesson {
  readonly id: string;
  readonly title: string;
  readonly type: string;
  readonly position: number;
  readonly preview: boolean;
  readonly body: string;
  readonly youtubeUrl: string | null;
  readonly materials: readonly LocalStudioMaterial[];
  readonly quiz: LocalStudioQuizSummary | null;
}

export interface LocalStudioStudent {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly role: string;
  readonly enrollments: number;
  readonly completedLessons: number;
  readonly quizAttempts: number;
  readonly lastActivityAt: string | null;
}

export interface LocalStudioAuditEntry {
  readonly id: string;
  readonly actorProfileId: string | null;
  readonly actorName: string | null;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string | null;
  readonly createdAt: string;
}

export interface LocalStudioVersion {
  readonly id: string;
  readonly version: number;
  readonly createdBy: string | null;
  readonly createdAt: string;
}

export interface LocalStudioAnnouncement {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly createdAt: string;
}

export interface LocalStudioLearningPath {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly level: string;
  readonly published: boolean;
  readonly position: number;
  readonly estimatedMinutes: number;
  readonly courses: readonly { readonly id: string; readonly title: string }[];
}

export interface LocalStudioLessonBlock {
  readonly id?: string;
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface LocalStudioLessonEditor {
  readonly lessonId: string;
  readonly title: string;
  readonly blocks: readonly LocalStudioLessonBlock[];
}

export interface LocalStudioMiniProject {
  readonly id: string;
  readonly courseId: string;
  readonly courseTitle: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly level: string;
  readonly estimatedMinutes: number;
  readonly goals: readonly string[];
  readonly requirements: readonly string[];
  readonly steps: readonly { readonly title: string; readonly description: string }[];
  readonly starterCode: string;
  readonly starterLanguage: string;
  readonly hints: readonly string[];
  readonly expectedOutput: string;
  readonly solutionCode: string;
  readonly solutionLanguage: string;
  readonly checklist: readonly string[];
  readonly published: boolean;
}

export interface LocalStudioContentReport {
  readonly id: string;
  readonly category: string;
  readonly message: string;
  readonly status: string;
  readonly resolutionNote: string | null;
  readonly courseId: string | null;
  readonly lessonId: string | null;
  readonly quizId: string | null;
  readonly reporterName: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface LocalStudioQuizQuestionDetail {
  readonly id: string;
  readonly type: string;
  readonly prompt: string;
  readonly points: number;
  readonly explanation: string;
  readonly options: readonly { readonly label: string; readonly isCorrect: boolean; readonly matchKey: string | null }[];
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface LocalStudioQuizDetail {
  readonly quiz: { readonly id: string; readonly title: string; readonly passPercent: number } | null;
  readonly questions: readonly LocalStudioQuizQuestionDetail[];
}

export interface LocalStudioFinalSummary {
  readonly id: string;
  readonly courseId: string;
  readonly title: string;
  readonly description: string | null;
  readonly version: number;
  readonly passPercent: number;
  readonly timeLimitSeconds: number | null;
  readonly published: boolean;
  readonly questionCount: number;
}

export interface LocalStudioFinalDetail {
  readonly final: Omit<LocalStudioFinalSummary, 'questionCount'>;
  readonly questions: readonly LocalStudioQuizQuestionDetail[];
}

export interface LocalStudioQuizQuestionInput {
  readonly type: 'single' | 'multiple' | 'boolean' | 'fill' | 'ordering' | 'matching' | 'image';
  readonly prompt: string;
  readonly points?: number;
  readonly explanation?: string;
  readonly options?: readonly string[];
  readonly correctIndexes?: readonly number[];
  readonly accepted?: readonly string[];
  readonly caseSensitive?: boolean;
  readonly placeholder?: string;
  readonly pairs?: readonly { readonly left: string; readonly right: string }[];
  readonly imageUrl?: string;
  readonly imageAlt?: string;
  readonly aspectRatio?: number;
  readonly regions?: readonly {
    readonly regionId: string;
    readonly label: string;
    readonly shape: 'rect' | 'circle';
    readonly xNorm: number;
    readonly yNorm: number;
    readonly widthNorm: number;
    readonly heightNorm: number;
    readonly isCorrect: boolean;
  }[];
}

export interface LocalStudioModule {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly position: number;
  readonly lessons: readonly LocalStudioLesson[];
}

export interface LocalStudioCourseDetail {
  readonly course: CourseSummary;
  readonly policy: { readonly requiresProjects: boolean; readonly minQuizPercent: number; readonly requiresFinal: boolean };
  readonly modules: readonly LocalStudioModule[];
}

export interface LocalStudioAnalytics {
  readonly courses: number;
  readonly publishedCourses: number;
  readonly modules: number;
  readonly lessons: number;
  readonly quizzes: number;
  readonly questions: number;
  readonly enrollments: number;
  readonly completedLessons: number;
  readonly quizAttempts: number;
  readonly bookmarks: number;
  readonly unreadNotifications: number;
}

export interface LocalStudioCategory {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly accent: string;
  readonly artworkKey: string;
  readonly position: number;
}

const INVALID_RESPONSE = new AppError({
  code: 'UNKNOWN',
  messageKey: 'studio.localInvalidResponse',
  safeMessage: 'Stüdyo yanıtı okunamadı.',
});
const NETWORK_ERROR = new AppError({
  code: 'NETWORK',
  messageKey: 'studio.localUnavailable',
  safeMessage: 'Yerel stüdyo hizmetine şu anda ulaşılamıyor.',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapHttpError(status: number): AppError {
  if (status === 401) return new AppError({ code: 'AUTH_REQUIRED', messageKey: 'studio.sessionRequired', safeMessage: 'Stüdyo için oturum açmanız gerekiyor.' });
  if (status === 403) return new AppError({ code: 'FORBIDDEN', messageKey: 'studio.forbidden', safeMessage: 'Bu alan yalnızca yöneticilere açıktır.' });
  if (status === 404) return new AppError({ code: 'NOT_FOUND', messageKey: 'studio.notFound', safeMessage: 'İçerik bulunamadı.' });
  if (status === 409) return new AppError({ code: 'CONFLICT', messageKey: 'studio.conflict', safeMessage: 'Bu kayıt zaten kullanılıyor.' });
  if (status === 400) return new AppError({ code: 'VALIDATION', messageKey: 'studio.invalidInput', safeMessage: 'Girilen içerik geçersiz.' });
  return status >= 500 ? NETWORK_ERROR : INVALID_RESPONSE;
}

function parseCourse(value: unknown): CourseSummary | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.slug !== 'string' || typeof value.title !== 'string') return null;
  if (typeof value.published !== 'boolean' || typeof value.contentVersion !== 'number') return null;
  const category = isRecord(value.category) && typeof value.category.id === 'string' && typeof value.category.name === 'string' && typeof value.category.slug === 'string'
    ? { id: value.category.id, name: value.category.name, slug: value.category.slug, accent: typeof value.category.accent === 'string' ? value.category.accent : '' }
    : null;
  return {
    id: value.id as CourseSummary['id'],
    slug: value.slug,
    categoryId: typeof value.categoryId === 'string' ? value.categoryId : null,
    category,
    title: value.title,
    subtitle: typeof value.subtitle === 'string' ? value.subtitle : null,
    description: typeof value.description === 'string' ? value.description : null,
    coverKey: typeof value.coverKey === 'string' ? value.coverKey : null,
    coverUrl: null,
    difficulty: (typeof value.difficulty === 'string' ? value.difficulty : 'beginner') as CourseSummary['difficulty'],
    language: typeof value.language === 'string' ? value.language : 'tr',
    estimatedMinutes: typeof value.estimatedMinutes === 'number' ? value.estimatedMinutes : null,
    skills: [],
    published: value.published,
    contentVersion: value.contentVersion,
    moduleCount: null,
    lessonCount: null,
    createdAt: '1970-01-01T00:00:00.000Z' as CourseSummary['createdAt'],
    updatedAt: '1970-01-01T00:00:00.000Z' as CourseSummary['updatedAt'],
  };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

const ANALYTICS_KEYS = [
  'courses', 'publishedCourses', 'modules', 'lessons', 'quizzes', 'questions',
  'enrollments', 'completedLessons', 'quizAttempts', 'bookmarks', 'unreadNotifications',
] as const;

function parseAnalytics(value: unknown): LocalStudioAnalytics | null {
  if (!isRecord(value) || ANALYTICS_KEYS.some((key) => !isCount(value[key]))) return null;
  return {
    courses: value.courses as number,
    publishedCourses: value.publishedCourses as number,
    modules: value.modules as number,
    lessons: value.lessons as number,
    quizzes: value.quizzes as number,
    questions: value.questions as number,
    enrollments: value.enrollments as number,
    completedLessons: value.completedLessons as number,
    quizAttempts: value.quizAttempts as number,
    bookmarks: value.bookmarks as number,
    unreadNotifications: value.unreadNotifications as number,
  };
}

function parseCategory(value: unknown): LocalStudioCategory | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || !value.id) return null;
  if (typeof value.slug !== 'string' || !/^[a-z0-9-]{2,80}$/.test(value.slug)) return null;
  if (typeof value.name !== 'string' || !value.name.trim()) return null;
  if (typeof value.description !== 'string') return null;
  if (typeof value.accent !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(value.accent)) return null;
  if (typeof value.artworkKey !== 'string') return null;
  if (!isCount(value.position) || value.position < 1) return null;
  return {
    id: value.id,
    slug: value.slug,
    name: value.name,
    description: value.description,
    accent: value.accent,
    artworkKey: value.artworkKey,
    position: value.position,
  };
}

function parseStudent(value: unknown): LocalStudioStudent | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.displayName !== 'string' || typeof value.email !== 'string' || typeof value.role !== 'string') return null;
  if (!isCount(value.enrollments) || !isCount(value.completedLessons) || !isCount(value.quizAttempts)) return null;
  if (value.lastActivityAt !== null && typeof value.lastActivityAt !== 'string') return null;
  return {
    id: value.id,
    displayName: value.displayName,
    email: value.email,
    role: value.role,
    enrollments: value.enrollments,
    completedLessons: value.completedLessons,
    quizAttempts: value.quizAttempts,
    lastActivityAt: value.lastActivityAt,
  };
}

function parseAuditEntry(value: unknown): LocalStudioAuditEntry | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.action !== 'string' || typeof value.targetType !== 'string' || typeof value.createdAt !== 'string') return null;
  if (value.actorProfileId !== null && typeof value.actorProfileId !== 'string') return null;
  if (value.actorName !== null && typeof value.actorName !== 'string') return null;
  if (value.targetId !== null && typeof value.targetId !== 'string') return null;
  return {
    id: value.id,
    actorProfileId: value.actorProfileId,
    actorName: value.actorName,
    action: value.action,
    targetType: value.targetType,
    targetId: value.targetId,
    createdAt: value.createdAt,
  };
}

function parseVersion(value: unknown): LocalStudioVersion | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || !isCount(value.version) || value.version < 1 || typeof value.createdAt !== 'string') return null;
  if (value.createdBy !== null && typeof value.createdBy !== 'string') return null;
  return { id: value.id, version: value.version, createdBy: value.createdBy, createdAt: value.createdAt };
}

function parseAnnouncement(value: unknown): LocalStudioAnnouncement | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.title !== 'string' || typeof value.body !== 'string' || typeof value.createdAt !== 'string') return null;
  return { id: value.id, title: value.title, body: value.body, createdAt: value.createdAt };
}

function parseMaterial(value: unknown): LocalStudioMaterial | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.title !== 'string' || typeof value.url !== 'string') return null;
  if (value.description !== null && typeof value.description !== 'string') return null;
  return { id: value.id, title: value.title, url: value.url, description: value.description };
}

function parseDetail(value: unknown): LocalStudioCourseDetail | null {
  if (!isRecord(value)) return null;
  const course = parseCourse(value.course);
  if (!course || !Array.isArray(value.modules)) return null;
  const modules: LocalStudioModule[] = [];
  for (const raw of value.modules) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string' || !Array.isArray(raw.lessons)) return null;
    const lessons: LocalStudioLesson[] = [];
    for (const lesson of raw.lessons) {
      if (!isRecord(lesson) || typeof lesson.id !== 'string' || typeof lesson.title !== 'string') return null;
      const materials: LocalStudioMaterial[] = [];
      if (Array.isArray(lesson.materials)) {
        for (const material of lesson.materials) {
          if (!isRecord(material) || typeof material.id !== 'string' || typeof material.title !== 'string' || typeof material.url !== 'string') return null;
          materials.push({
            id: material.id,
            title: material.title,
            url: material.url,
            description: typeof material.description === 'string' ? material.description : null,
          });
        }
      }
      let quiz: LocalStudioQuizSummary | null = null;
      if (isRecord(lesson.quiz)) {
        if (typeof lesson.quiz.id !== 'string' || typeof lesson.quiz.title !== 'string' || !isCount(lesson.quiz.questionCount) || !isCount(lesson.quiz.passPercent)) return null;
        quiz = {
          id: lesson.quiz.id,
          title: lesson.quiz.title,
          passPercent: lesson.quiz.passPercent,
          questionCount: lesson.quiz.questionCount,
        };
      } else if (lesson.quiz !== null && lesson.quiz !== undefined) {
        return null;
      }
      lessons.push({
        id: lesson.id,
        title: lesson.title,
        type: typeof lesson.type === 'string' ? lesson.type : 'reading',
        position: typeof lesson.position === 'number' ? lesson.position : 0,
        preview: lesson.preview === true,
        body: typeof lesson.body === 'string' ? lesson.body : '',
        youtubeUrl: typeof lesson.youtubeUrl === 'string' ? lesson.youtubeUrl : null,
        materials,
        quiz,
      });
    }
    modules.push({
      id: raw.id,
      name: raw.name,
      description: typeof raw.description === 'string' ? raw.description : '',
      position: typeof raw.position === 'number' ? raw.position : 0,
      lessons,
    });
  }
  const policyRaw = value.policy;
  const policy = isRecord(policyRaw) && typeof policyRaw.requiresProjects === 'boolean' && isCount(policyRaw.minQuizPercent)
    ? { requiresProjects: policyRaw.requiresProjects, minQuizPercent: policyRaw.minQuizPercent, requiresFinal: policyRaw.requiresFinal === true }
    : { requiresProjects: false, minQuizPercent: 70, requiresFinal: false };
  return { course, policy, modules };
}

function parseFinalSummary(value: unknown): LocalStudioFinalSummary | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.courseId !== 'string' ||
      typeof value.title !== 'string' || !isCount(value.version) || !isCount(value.passPercent) ||
      typeof value.published !== 'boolean' || !isCount(value.questionCount)) return null;
  if (value.description !== null && typeof value.description !== 'string') return null;
  if (value.timeLimitSeconds !== null && !isCount(value.timeLimitSeconds)) return null;
  return {
    id: value.id,
    courseId: value.courseId,
    title: value.title,
    description: value.description,
    version: value.version,
    passPercent: value.passPercent,
    timeLimitSeconds: value.timeLimitSeconds,
    published: value.published,
    questionCount: value.questionCount,
  };
}

function parseQuestionList(value: unknown): LocalStudioQuizQuestionDetail[] | null {
  if (!Array.isArray(value)) return null;
  const questions: LocalStudioQuizQuestionDetail[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.type !== 'string' || typeof entry.prompt !== 'string') return null;
    if (!isCount(entry.points) || typeof entry.explanation !== 'string' || !Array.isArray(entry.options) || !isRecord(entry.payload)) return null;
    const options: { label: string; isCorrect: boolean; matchKey: string | null }[] = [];
    for (const option of entry.options) {
      if (!isRecord(option) || typeof option.label !== 'string' || typeof option.isCorrect !== 'boolean') return null;
      if (option.matchKey !== null && typeof option.matchKey !== 'string') return null;
      options.push({ label: option.label, isCorrect: option.isCorrect, matchKey: option.matchKey });
    }
    questions.push({
      id: entry.id,
      type: entry.type,
      prompt: entry.prompt,
      points: entry.points,
      explanation: entry.explanation,
      options,
      payload: entry.payload,
    });
  }
  return questions;
}

/** Minimal local admin studio adapter; reuses the Supabase studio surface for list/create/publish. */
export class LocalStudioHttpRepository extends SupabaseStudioRepository {
  private readonly basePath: string;
  private readonly fetcher: FetchLike;

  constructor(options: { readonly baseUrl?: string; readonly fetcher?: FetchLike } = {}) {
    super();
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
    const baseUrl = options.baseUrl ?? '';
    if (baseUrl) {
      let parsed: URL;
      try { parsed = new URL(baseUrl); } catch { throw new Error('Local studio URL must be loopback.'); }
      if (parsed.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(parsed.hostname) || !parsed.port || parsed.username || parsed.password) {
        throw new Error('Local studio URL must be loopback.');
      }
      this.basePath = parsed.origin;
    } else {
      this.basePath = '';
    }
  }

  private async action(action: string, payload: Record<string, unknown> = {}): Promise<Result<Record<string, unknown>>> {
    try {
      const response = await this.fetcher(`${this.basePath}/api/admin/studio`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
        credentials: 'same-origin',
        redirect: 'error',
      });
      if (!response.ok) return err(mapHttpError(response.status));
      const text = await response.text();
      if (text.length > 512_000) return err(INVALID_RESPONSE);
      const envelope: unknown = JSON.parse(text);
      return isRecord(envelope) && isRecord(envelope.data) ? ok(envelope.data) : err(INVALID_RESPONSE);
    } catch {
      return err(NETWORK_ERROR);
    }
  }

  override async listManagedCourses(): Promise<Result<readonly CourseSummary[]>> {
    const response = await this.action('listCourses');
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const courses = response.data.items.map(parseCourse);
    return courses.some((course) => course === null) ? err(INVALID_RESPONSE) : ok(courses as CourseSummary[]);
  }

  override async saveCourseDraft(draft: StudioCourseDraft): Promise<Result<CourseSummary>> {
    const response = draft.id
      ? await this.action('updateCourse', {
          courseId: draft.id,
          title: draft.title,
          subtitle: draft.subtitle ?? '',
          description: draft.description ?? '',
        })
      : await this.action('createCourse', {
          title: draft.title,
          slug: draft.slug,
          subtitle: draft.subtitle ?? '',
          description: draft.description ?? '',
          categoryId: draft.categoryId,
        });
    if (!response.ok) return response;
    const course = parseCourse(response.data);
    return course ? ok(course) : err(INVALID_RESPONSE);
  }

  override async setCoursePublished(courseId: CourseId, published: boolean): Promise<Result<CourseSummary>> {
    const response = await this.action('publishCourse', { courseId, published });
    if (!response.ok) return response;
    const course = parseCourse(response.data);
    return course ? ok(course) : err(INVALID_RESPONSE);
  }

  async getCourse(courseId: string): Promise<Result<LocalStudioCourseDetail>> {
    const response = await this.action('getCourse', { courseId });
    if (!response.ok) return response;
    const detail = parseDetail(response.data);
    return detail ? ok(detail) : err(INVALID_RESPONSE);
  }

  async updateCourse(input: { readonly courseId: string; readonly title: string; readonly subtitle: string; readonly description: string }): Promise<Result<CourseSummary>> {
    const response = await this.action('updateCourse', input);
    if (!response.ok) return response;
    const course = parseCourse(response.data);
    return course ? ok(course) : err(INVALID_RESPONSE);
  }

  async updateCoursePolicy(input: {
    readonly courseId: string;
    readonly requiresProjects: boolean;
    readonly minQuizPercent: number;
    readonly requiresFinal?: boolean;
  }): Promise<Result<void>> {
    const response = await this.action('updateCoursePolicy', input);
    return response.ok ? ok(undefined) : response;
  }

  async addModule(courseId: string, name: string): Promise<Result<{ readonly id: string }>> {
    const response = await this.action('addModule', { courseId, name });
    if (!response.ok) return response;
    return typeof response.data.id === 'string' ? ok({ id: response.data.id }) : err(INVALID_RESPONSE);
  }

  async addLesson(moduleId: string, title: string): Promise<Result<{ readonly id: string }>> {
    const response = await this.action('addLesson', { moduleId, title });
    if (!response.ok) return response;
    return typeof response.data.id === 'string' ? ok({ id: response.data.id }) : err(INVALID_RESPONSE);
  }

  async updateLesson(input: { readonly lessonId: string; readonly title: string; readonly body: string }): Promise<Result<void>> {
    const response = await this.action('updateLesson', input);
    return response.ok ? ok(undefined) : response;
  }

  async setLessonPreview(lessonId: string, preview: boolean): Promise<Result<void>> {
    const response = await this.action('setLessonPreview', { lessonId, preview });
    return response.ok ? ok(undefined) : response;
  }

  async addYoutube(lessonId: string, url: string): Promise<Result<void>> {    const response = await this.action('addYoutube', { lessonId, url });
    return response.ok ? ok(undefined) : response;
  }

  async saveQuiz(input: {
    readonly lessonId: string;
    readonly title: string;
    readonly prompt: string;
    readonly options: readonly string[];
    readonly correctIndex: number;
    readonly passPercent: number;
  }): Promise<Result<void>> {
    const response = await this.action('addQuiz', input);
    return response.ok ? ok(undefined) : response;
  }

  async getAnalytics(): Promise<Result<LocalStudioAnalytics>> {
    const response = await this.action('analytics');
    if (!response.ok) return response;
    const analytics = parseAnalytics(response.data);
    return analytics ? ok(analytics) : err(INVALID_RESPONSE);
  }

  async listCategories(): Promise<Result<readonly LocalStudioCategory[]>> {
    const response = await this.action('listCategories');
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const categories = response.data.items.map(parseCategory);
    return categories.some((category) => category === null)
      ? err(INVALID_RESPONSE)
      : ok(categories as LocalStudioCategory[]);
  }

  async createCategory(input: {
    readonly name: string;
    readonly slug: string;
    readonly accent?: string;
  }): Promise<Result<LocalStudioCategory>> {
    const response = await this.action('createCategory', input);
    if (!response.ok) return response;
    const category = parseCategory(response.data);
    return category ? ok(category) : err(INVALID_RESPONSE);
  }

  async updateCategory(input: {
    readonly categoryId: string;
    readonly name?: string;
    readonly description?: string;
    readonly accent?: string;
  }): Promise<Result<void>> {
    const response = await this.action('updateCategory', input);
    return response.ok ? ok(undefined) : response;
  }

  async listStudents(): Promise<Result<readonly LocalStudioStudent[]>> {
    const response = await this.action('listStudents');
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const students = response.data.items.map(parseStudent);
    return students.some((student) => student === null) ? err(INVALID_RESPONSE) : ok(students as LocalStudioStudent[]);
  }

  async createAnnouncement(input: { readonly title: string; readonly body: string }): Promise<Result<LocalStudioAnnouncement>> {
    const response = await this.action('createAnnouncement', input);
    if (!response.ok) return response;
    const announcement = parseAnnouncement(response.data);
    return announcement ? ok(announcement) : err(INVALID_RESPONSE);
  }

  async listAnnouncements(): Promise<Result<readonly LocalStudioAnnouncement[]>> {
    const response = await this.action('listAnnouncements');
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items = response.data.items.map(parseAnnouncement);
    return items.some((item) => item === null) ? err(INVALID_RESPONSE) : ok(items as LocalStudioAnnouncement[]);
  }

  async listAudit(): Promise<Result<readonly LocalStudioAuditEntry[]>> {
    const response = await this.action('listAudit');
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items = response.data.items.map(parseAuditEntry);
    return items.some((item) => item === null) ? err(INVALID_RESPONSE) : ok(items as LocalStudioAuditEntry[]);
  }

  async listVersions(courseId: string): Promise<Result<readonly LocalStudioVersion[]>> {
    const response = await this.action('listVersions', { courseId });
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items = response.data.items.map(parseVersion);
    return items.some((item) => item === null) ? err(INVALID_RESPONSE) : ok(items as LocalStudioVersion[]);
  }

  async restoreVersion(courseId: string, versionId: string): Promise<Result<CourseSummary>> {
    const response = await this.action('restoreVersion', { courseId, versionId });
    if (!response.ok) return response;
    const course = parseCourse(response.data);
    return course ? ok(course) : err(INVALID_RESPONSE);
  }

  async addMaterial(input: {
    readonly lessonId: string;
    readonly title: string;
    readonly url: string;
    readonly description?: string;
  }): Promise<Result<LocalStudioMaterial>> {
    const response = await this.action('addMaterial', input);
    if (!response.ok) return response;
    const material = parseMaterial({
      id: response.data.id,
      title: response.data.title,
      url: response.data.url,
      description: response.data.description ?? null,
    });
    return material ? ok(material) : err(INVALID_RESPONSE);
  }

  async deleteMaterial(lessonId: string, blockId: string): Promise<Result<void>> {
    const response = await this.action('deleteMaterial', { lessonId, blockId });
    return response.ok ? ok(undefined) : response;
  }

  async getLessonEditor(lessonId: string): Promise<Result<LocalStudioLessonEditor>> {
    const response = await this.action('getLessonEditor', { lessonId });
    if (!response.ok) return response;
    if (typeof response.data.lessonId !== 'string' || typeof response.data.title !== 'string' || !Array.isArray(response.data.blocks)) {
      return err(INVALID_RESPONSE);
    }
    const blocks: LocalStudioLessonBlock[] = [];
    for (const raw of response.data.blocks) {
      if (!isRecord(raw) || typeof raw.type !== 'string' || !isRecord(raw.payload)) return err(INVALID_RESPONSE);
      blocks.push({ id: typeof raw.id === 'string' ? raw.id : undefined, type: raw.type, payload: raw.payload });
    }
    return ok({ lessonId: response.data.lessonId, title: response.data.title, blocks });
  }

  async saveLessonBlocks(lessonId: string, blocks: readonly LocalStudioLessonBlock[]): Promise<Result<{ readonly blocks: number }>> {
    const response = await this.action('saveLessonBlocks', {
      lessonId,
      blocks: blocks.map((block) => ({ type: block.type, payload: block.payload })),
    });
    if (!response.ok) return response;
    return isCount(response.data.blocks) ? ok({ blocks: response.data.blocks }) : err(INVALID_RESPONSE);
  }

  async listProjects(courseId?: string): Promise<Result<readonly LocalStudioMiniProject[]>> {
    const response = await this.action('listProjectsAdmin', courseId ? { courseId } : {});
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items: LocalStudioMiniProject[] = [];
    for (const raw of response.data.items) {
      if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.courseId !== 'string' || typeof raw.courseTitle !== 'string') return err(INVALID_RESPONSE);
      if (typeof raw.slug !== 'string' || typeof raw.title !== 'string' || typeof raw.description !== 'string' || typeof raw.level !== 'string') return err(INVALID_RESPONSE);
      if (!isCount(raw.estimatedMinutes) || typeof raw.starterCode !== 'string' || typeof raw.starterLanguage !== 'string') return err(INVALID_RESPONSE);
      if (typeof raw.expectedOutput !== 'string' || typeof raw.solutionCode !== 'string' || typeof raw.solutionLanguage !== 'string') return err(INVALID_RESPONSE);
      if (typeof raw.published !== 'boolean') return err(INVALID_RESPONSE);
      const goals = Array.isArray(raw.goals) ? raw.goals.filter((item): item is string => typeof item === 'string') : [];
      const requirements = Array.isArray(raw.requirements) ? raw.requirements.filter((item): item is string => typeof item === 'string') : [];
      const hints = Array.isArray(raw.hints) ? raw.hints.filter((item): item is string => typeof item === 'string') : [];
      const checklist = Array.isArray(raw.checklist) ? raw.checklist.filter((item): item is string => typeof item === 'string') : [];
      const steps: { title: string; description: string }[] = [];
      if (Array.isArray(raw.steps)) {
        for (const step of raw.steps) {
          if (!isRecord(step) || typeof step.title !== 'string' || typeof step.description !== 'string') return err(INVALID_RESPONSE);
          steps.push({ title: step.title, description: step.description });
        }
      }
      items.push({
        id: raw.id, courseId: raw.courseId, courseTitle: raw.courseTitle, slug: raw.slug, title: raw.title,
        description: raw.description, level: raw.level, estimatedMinutes: raw.estimatedMinutes as number,
        goals, requirements, steps, starterCode: raw.starterCode, starterLanguage: raw.starterLanguage,
        hints, expectedOutput: raw.expectedOutput, solutionCode: raw.solutionCode,
        solutionLanguage: raw.solutionLanguage, checklist, published: raw.published,
      });
    }
    return ok(items);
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
    const response = await this.action('saveMiniProject', input);
    if (!response.ok) return response;
    return typeof response.data.id === 'string' ? ok({ id: response.data.id }) : err(INVALID_RESPONSE);
  }

  async setProjectPublished(projectId: string, published: boolean): Promise<Result<void>> {
    const response = await this.action('setMiniProjectPublished', { projectId, published });
    return response.ok ? ok(undefined) : response;
  }

  async listReports(status?: string): Promise<Result<readonly LocalStudioContentReport[]>> {
    const response = await this.action('listContentReports', status ? { status } : {});
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items: LocalStudioContentReport[] = [];
    for (const raw of response.data.items) {
      if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.category !== 'string' || typeof raw.message !== 'string') return err(INVALID_RESPONSE);
      if (typeof raw.status !== 'string' || typeof raw.createdAt !== 'string' || typeof raw.updatedAt !== 'string') return err(INVALID_RESPONSE);
      items.push({
        id: raw.id,
        category: raw.category,
        message: raw.message,
        status: raw.status,
        resolutionNote: typeof raw.resolutionNote === 'string' ? raw.resolutionNote : null,
        courseId: typeof raw.courseId === 'string' ? raw.courseId : null,
        lessonId: typeof raw.lessonId === 'string' ? raw.lessonId : null,
        quizId: typeof raw.quizId === 'string' ? raw.quizId : null,
        reporterName: typeof raw.reporterName === 'string' ? raw.reporterName : null,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
      });
    }
    return ok(items);
  }

  async updateReport(reportId: string, status: 'open' | 'reviewing' | 'resolved' | 'dismissed', resolutionNote?: string): Promise<Result<void>> {
    const response = await this.action('updateContentReport', { reportId, status, ...(resolutionNote ? { resolutionNote } : {}) });
    return response.ok ? ok(undefined) : response;
  }

  async listPaths(): Promise<Result<readonly LocalStudioLearningPath[]>> {
    const response = await this.action('listPathsAdmin');
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items: LocalStudioLearningPath[] = [];
    for (const raw of response.data.items) {
      if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.slug !== 'string' || typeof raw.title !== 'string') return err(INVALID_RESPONSE);
      if (typeof raw.subtitle !== 'string' || typeof raw.description !== 'string' || typeof raw.level !== 'string') return err(INVALID_RESPONSE);
      if (typeof raw.published !== 'boolean' || !isCount(raw.position) || !isCount(raw.estimatedMinutes) || !Array.isArray(raw.courses)) return err(INVALID_RESPONSE);
      const courses: { id: string; title: string }[] = [];
      for (const course of raw.courses) {
        if (!isRecord(course) || typeof course.id !== 'string' || typeof course.title !== 'string') return err(INVALID_RESPONSE);
        courses.push({ id: course.id, title: course.title });
      }
      items.push({
        id: raw.id, slug: raw.slug, title: raw.title, subtitle: raw.subtitle, description: raw.description,
        level: raw.level, published: raw.published, position: raw.position as number,
        estimatedMinutes: raw.estimatedMinutes as number, courses,
      });
    }
    return ok(items);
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
  }): Promise<Result<{ readonly id: string }>> {
    const response = await this.action('saveLearningPath', input);
    if (!response.ok) return response;
    return typeof response.data.id === 'string' ? ok({ id: response.data.id }) : err(INVALID_RESPONSE);
  }

  async getQuizQuestions(lessonId: string): Promise<Result<LocalStudioQuizDetail>> {
    const response = await this.action('getQuizQuestions', { lessonId });
    if (!response.ok) return response;
    const quizRaw = response.data.quiz;
    const quiz = isRecord(quizRaw) && typeof quizRaw.id === 'string' && typeof quizRaw.title === 'string' && isCount(quizRaw.passPercent)
      ? { id: quizRaw.id, title: quizRaw.title, passPercent: quizRaw.passPercent }
      : quizRaw === null
        ? null
        : undefined;
    if (quiz === undefined || !Array.isArray(response.data.questions)) return err(INVALID_RESPONSE);
    const questions: LocalStudioQuizQuestionDetail[] = [];
    for (const entry of response.data.questions) {
      if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.type !== 'string' || typeof entry.prompt !== 'string') {
        return err(INVALID_RESPONSE);
      }
      if (!isCount(entry.points) || typeof entry.explanation !== 'string' || !Array.isArray(entry.options) || !isRecord(entry.payload)) {
        return err(INVALID_RESPONSE);
      }
      const options: { label: string; isCorrect: boolean; matchKey: string | null }[] = [];
      for (const option of entry.options) {
        if (!isRecord(option) || typeof option.label !== 'string' || typeof option.isCorrect !== 'boolean') return err(INVALID_RESPONSE);
        if (option.matchKey !== null && typeof option.matchKey !== 'string') return err(INVALID_RESPONSE);
        options.push({ label: option.label, isCorrect: option.isCorrect, matchKey: option.matchKey });
      }
      questions.push({
        id: entry.id,
        type: entry.type,
        prompt: entry.prompt,
        points: entry.points,
        explanation: entry.explanation,
        options,
        payload: entry.payload,
      });
    }
    return ok({ quiz, questions });
  }

  async saveQuizQuestions(input: {
    readonly lessonId: string;
    readonly title: string;
    readonly passPercent: number;
    readonly questions: readonly LocalStudioQuizQuestionInput[];
  }): Promise<Result<{ readonly questionCount: number }>> {
    const response = await this.action('saveQuizQuestions', input);
    if (!response.ok) return response;
    return isCount(response.data.questions) ? ok({ questionCount: response.data.questions }) : err(INVALID_RESPONSE);
  }

  async listCourseFinals(): Promise<Result<readonly LocalStudioFinalSummary[]>> {
    const response = await this.action('listCourseFinals', {});
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items: LocalStudioFinalSummary[] = [];
    for (const entry of response.data.items) {
      const summary = parseFinalSummary(entry);
      if (!summary) return err(INVALID_RESPONSE);
      items.push(summary);
    }
    return ok(items);
  }

  async getFinalEditor(finalId: string): Promise<Result<LocalStudioFinalDetail>> {
    const response = await this.action('getFinalEditor', { finalId });
    if (!response.ok) return response;
    const finalRaw = (response.data as { final?: unknown }).final;
    if (!isRecord(finalRaw)) return err(INVALID_RESPONSE);
    const questions = parseQuestionList((response.data as { questions?: unknown }).questions);
    if (!questions) return err(INVALID_RESPONSE);
    const final = parseFinalSummary({ ...finalRaw, questionCount: questions.length });
    if (!final) return err(INVALID_RESPONSE);
    return ok({
      final: {
        id: final.id,
        courseId: final.courseId,
        title: final.title,
        description: final.description,
        version: final.version,
        passPercent: final.passPercent,
        timeLimitSeconds: final.timeLimitSeconds,
        published: final.published,
      },
      questions,
    });
  }

  async saveFinal(input: {
    readonly courseId: string;
    readonly title: string;
    readonly description: string | null;
    readonly passPercent: number;
    readonly timeLimitSeconds: number | null;
    readonly questions: readonly LocalStudioQuizQuestionInput[];
  }): Promise<Result<{ readonly finalId: string; readonly questionCount: number }>> {
    const response = await this.action('saveFinal', input);
    if (!response.ok) return response;
    return typeof response.data.finalId === 'string' && isCount(response.data.questions)
      ? ok({ finalId: response.data.finalId, questionCount: response.data.questions })
      : err(INVALID_RESPONSE);
  }

  async setFinalPublished(finalId: string, published: boolean): Promise<Result<void>> {
    const response = await this.action('setFinalPublished', { finalId, published });
    return response.ok ? ok(undefined) : response;
  }
}