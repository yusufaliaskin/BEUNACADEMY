import { AppError, err, ok, type Result } from '@/contracts/errors';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface LocalLearningHttpRepositoryOptions { readonly baseUrl?: string; readonly fetcher?: FetchLike; }
export interface LocalEnrollmentReceiptDto { readonly courseId: string; readonly status: 'active'; readonly created: boolean; }
export interface LocalLessonProgressDto {
  readonly lessonId: string; readonly completedPercent: number; readonly completed: boolean; readonly revision: number;
  readonly startedAt: string | null; readonly completedAt: string | null; readonly updatedAt: string;
}
export interface LocalCourseProgressDto { readonly courseId: string; readonly items: readonly LocalLessonProgressDto[]; }
export interface LocalCompletionRequirementDto { readonly key: string; readonly label: string; readonly done: boolean; readonly detail: string | null; }
export interface LocalCourseCompletionDto {
  readonly courseId: string;
  readonly courseTitle: string;
  readonly courseSlug: string;
  readonly completed: boolean;
  readonly completedAt: string | null;
  readonly percent: number;
  readonly lessonsCompleted: number;
  readonly lessonsTotal: number;
  readonly quizzesPassed: number;
  readonly quizzesTotal: number;
  readonly projectsCompleted: number;
  readonly projectsTotal: number;
  readonly final: { readonly id: string; readonly title: string; readonly passPercent: number; readonly percent: number | null; readonly passed: boolean } | null;
  readonly finalRequired: boolean;
  readonly requirements: readonly LocalCompletionRequirementDto[];
  readonly nextCourse: { readonly id: string; readonly slug: string; readonly title: string } | null;
}
export interface LocalLessonBlockDto { readonly id: string; readonly type: string; readonly position: number; readonly fields: Readonly<Record<string, unknown>>; }
/** Public quiz pointer for a written lesson. Answer keys and explanations are never part of this DTO. */
export interface LocalLessonQuizDto { readonly id: string; readonly title: string; readonly passPercent: number; }
export interface LocalLessonLinkDto { readonly id: string; readonly title: string; }
export interface LocalLessonDto {
  readonly course: { readonly id: string; readonly slug: string; readonly title: string };
  readonly module: { readonly id: string; readonly title: string; readonly position: number };
  readonly lesson: { readonly id: string; readonly title: string; readonly type: 'reading' | 'practice'; readonly position: number; readonly estimatedMinutes: number; readonly objective: string | null };
  readonly quiz: LocalLessonQuizDto | null;
  readonly previousLesson: LocalLessonLinkDto | null;
  readonly nextLesson: LocalLessonLinkDto | null;
  readonly blocks: readonly LocalLessonBlockDto[];
}
export interface LocalLessonProgressWriteDto { readonly courseId: string; readonly lessonId: string; readonly revision: number; }
export interface LocalCourseSummaryDto {
  readonly id: string; readonly slug: string; readonly title: string; readonly subtitle: string; readonly description: string;
  readonly coverKey: string | null; readonly difficulty: string; readonly language: string; readonly estimatedMinutes: number | null;
  readonly category: { readonly name: string; readonly slug: string };
}
export interface LocalEnrollmentListItemDto {
  readonly enrollment: { readonly id: string; readonly courseId: string; readonly status: 'active' | 'completed'; readonly enrolledAt: string; readonly completedAt: string | null };
  readonly course: LocalCourseSummaryDto;
  readonly progress: { readonly percent: number | null; readonly completedLessons: number; readonly totalLessons: number; readonly completedModules: number; readonly totalModules: number; readonly lastLessonId: string | null; readonly lastActivityAt: string | null; readonly completedAt: string | null };
  readonly lastLesson: { readonly id: string; readonly title: string; readonly moduleId: string; readonly moduleTitle: string; readonly position: number } | null;
}
export interface LocalEnrollmentListDto { readonly items: readonly LocalEnrollmentListItemDto[]; }

/** Focused port over the local learning HTTP use cases; this is not a Supabase repository facade. */
export interface LocalLearningHttpPort {
  listEnrollments(): Promise<Result<LocalEnrollmentListDto>>;
  enroll(input: { readonly courseId: string; readonly operationId: string }): Promise<Result<LocalEnrollmentReceiptDto>>;
  getCourseProgress(courseId: string): Promise<Result<LocalCourseProgressDto>>;
  getCourseCompletion?(courseId: string): Promise<Result<LocalCourseCompletionDto>>;
  getLesson(input: { readonly courseId: string; readonly lessonId: string }): Promise<Result<LocalLessonDto>>;
  saveLessonProgress(input: { readonly courseId: string; readonly lessonId: string; readonly operationId: string; readonly completedPercent: number; readonly completed: boolean; readonly expectedRevision?: number }): Promise<Result<LocalLessonProgressWriteDto>>;
}

const INVALID_RESPONSE = new AppError({ code: 'UNKNOWN', messageKey: 'learning.localInvalidResponse', safeMessage: 'Öğrenme yanıtı okunamadı.' });
const NETWORK_ERROR = new AppError({ code: 'NETWORK', messageKey: 'learning.localUnavailable', safeMessage: 'Öğrenme hizmetine şu anda ulaşılamıyor.' });
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function nonEmpty(value: unknown): value is string { return typeof value === 'string' && value.length > 0; }
function integer(value: unknown, min = 0): value is number { return typeof value === 'number' && Number.isInteger(value) && value >= min; }
function nullableString(value: unknown): value is string | null { return value === null || typeof value === 'string'; }
function dateOrNull(value: unknown): value is string | null { return value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value))); }

function parseCourse(value: unknown): LocalCourseSummaryDto | null {
  if (!isRecord(value) || !nonEmpty(value.id) || !nonEmpty(value.slug) || !nonEmpty(value.title) || !nonEmpty(value.subtitle) || !nonEmpty(value.description) ||
      !nullableString(value.coverKey) || !nonEmpty(value.difficulty) || !nonEmpty(value.language) ||
      !(value.estimatedMinutes === null || integer(value.estimatedMinutes)) || !isRecord(value.category) || !nonEmpty(value.category.name) || !nonEmpty(value.category.slug)) return null;
  return { id: value.id, slug: value.slug, title: value.title, subtitle: value.subtitle, description: value.description, coverKey: value.coverKey,
    difficulty: value.difficulty, language: value.language, estimatedMinutes: value.estimatedMinutes, category: { name: value.category.name, slug: value.category.slug } };
}
function parseEnrollmentItem(value: unknown): LocalEnrollmentListItemDto | null {
  if (!isRecord(value) || !isRecord(value.enrollment) || !isRecord(value.progress)) return null;
  const enrollment = value.enrollment; const progress = value.progress; const course = parseCourse(value.course);
  if (!course || !nonEmpty(enrollment.id) || !nonEmpty(enrollment.courseId) || (enrollment.status !== 'active' && enrollment.status !== 'completed') ||
      !dateOrNull(enrollment.enrolledAt) || enrollment.enrolledAt === null || !dateOrNull(enrollment.completedAt) ||
      !(progress.percent === null || (integer(progress.percent) && progress.percent <= 100)) || !integer(progress.completedLessons) || !integer(progress.totalLessons) ||
      !integer(progress.completedModules) || !integer(progress.totalModules) || !nullableString(progress.lastLessonId) || !dateOrNull(progress.lastActivityAt) || !dateOrNull(progress.completedAt)) return null;
  let lastLesson: LocalEnrollmentListItemDto['lastLesson'] = null;
  if (value.lastLesson !== null) {
    const item = value.lastLesson;
    if (!isRecord(item) || !nonEmpty(item.id) || !nonEmpty(item.title) || !nonEmpty(item.moduleId) || !nonEmpty(item.moduleTitle) || !integer(item.position)) return null;
    lastLesson = { id: item.id, title: item.title, moduleId: item.moduleId, moduleTitle: item.moduleTitle, position: item.position };
  }
  if (course.id !== enrollment.courseId) return null;
  return { enrollment: { id: enrollment.id, courseId: enrollment.courseId, status: enrollment.status, enrolledAt: enrollment.enrolledAt, completedAt: enrollment.completedAt }, course,
    progress: { percent: progress.percent, completedLessons: progress.completedLessons, totalLessons: progress.totalLessons, completedModules: progress.completedModules,
      totalModules: progress.totalModules, lastLessonId: progress.lastLessonId, lastActivityAt: progress.lastActivityAt, completedAt: progress.completedAt }, lastLesson };
}
function parseLessonProgress(value: unknown): LocalLessonProgressDto | null {
  if (!isRecord(value) || !nonEmpty(value.lessonId) || !integer(value.completedPercent) || value.completedPercent > 100 || typeof value.completed !== 'boolean' ||
      !integer(value.revision) || !dateOrNull(value.startedAt) || !dateOrNull(value.completedAt) || !dateOrNull(value.updatedAt) || value.updatedAt === null) return null;
  return { lessonId: value.lessonId, completedPercent: value.completedPercent, completed: value.completed, revision: value.revision, startedAt: value.startedAt, completedAt: value.completedAt, updatedAt: value.updatedAt };
}
function parseProgress(value: unknown): LocalCourseProgressDto | null {
  if (!isRecord(value) || !nonEmpty(value.courseId) || !Array.isArray(value.items)) return null;
  const items = value.items.map(parseLessonProgress);
  return items.some((item) => item === null) ? null : { courseId: value.courseId, items: items as LocalLessonProgressDto[] };
}
function parseLessonQuiz(value: unknown): LocalLessonQuizDto | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || !nonEmpty(value.id) || !nonEmpty(value.title) || !integer(value.passPercent) || value.passPercent > 100) return undefined;
  return { id: value.id, title: value.title, passPercent: value.passPercent };
}
const LESSON_LINK_ID_PATTERN = /^[A-Za-z0-9_-]{1,150}$/;

function parseLessonLink(value: unknown): LocalLessonLinkDto | null | undefined {
  if (value === undefined || value === null) return null;
  if (!isRecord(value) || typeof value.id !== 'string' || !LESSON_LINK_ID_PATTERN.test(value.id) || !nonEmpty(value.title)) return undefined;
  return { id: value.id, title: value.title };
}

function parseLesson(value: unknown): LocalLessonDto | null {
  if (!isRecord(value) || !isRecord(value.course) || !isRecord(value.module) || !isRecord(value.lesson) || !Array.isArray(value.blocks)) return null;
  const c = value.course; const m = value.module; const l = value.lesson;
  if (!nonEmpty(c.id) || !nonEmpty(c.slug) || !nonEmpty(c.title) || !nonEmpty(m.id) || !nonEmpty(m.title) || !integer(m.position) || !nonEmpty(l.id) || !nonEmpty(l.title) ||
      (l.type !== 'reading' && l.type !== 'practice') || !integer(l.position) || !integer(l.estimatedMinutes, 1) || !nullableString(l.objective)) return null;
  const quiz = parseLessonQuiz(value.quiz);
  if (quiz === undefined) return null;
  const previousLesson = parseLessonLink(value.previousLesson);
  const nextLesson = parseLessonLink(value.nextLesson);
  if (previousLesson === undefined || nextLesson === undefined) return null;
  const blocks: LocalLessonBlockDto[] = [];
  for (const raw of value.blocks) {
    if (!isRecord(raw) || !nonEmpty(raw.id) || !nonEmpty(raw.type) || !integer(raw.position)) return null;
    const fields = isRecord(raw.payload) ? raw.payload : {};
    blocks.push({ id: raw.id, type: raw.type, position: raw.position, fields });
  }
  return { course: { id: c.id, slug: c.slug, title: c.title }, module: { id: m.id, title: m.title, position: m.position },
    lesson: { id: l.id, title: l.title, type: l.type, position: l.position, estimatedMinutes: l.estimatedMinutes, objective: l.objective },
    quiz, previousLesson, nextLesson, blocks };
}
function mapHttpError(status: number): AppError {
  if (status === 401) return new AppError({ code: 'AUTH_REQUIRED', messageKey: 'learning.sessionRequired', safeMessage: 'Bu işlem için öğrenci oturumu gerekli.' });
  if (status === 403) return new AppError({ code: 'FORBIDDEN', messageKey: 'learning.accessDenied', safeMessage: 'Bu öğrenme içeriğine erişim izniniz yok.' });
  if (status === 404) return new AppError({ code: 'NOT_FOUND', messageKey: 'learning.notFound', safeMessage: 'Öğrenme içeriği bulunamadı.' });
  if (status === 409) return new AppError({ code: 'CONFLICT', messageKey: 'learning.progressConflict', safeMessage: 'Öğrenme verisi başka bir işlemle değişti.' });
  if (status === 429) return new AppError({ code: 'RATE_LIMIT', messageKey: 'learning.rateLimited', safeMessage: 'Çok sık işlem yapıldı. Biraz sonra yeniden deneyin.' });
  return status >= 500 ? NETWORK_ERROR : INVALID_RESPONSE;
}

/** Fetch includes the browser-managed HttpOnly session cookie; raw cookie/token data never enters this client API. */
function numberValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseCompletion(value: unknown): LocalCourseCompletionDto | null {
  if (!isRecord(value) || !nonEmpty(value.courseId) || !nonEmpty(value.courseTitle) || !nonEmpty(value.courseSlug) ||
      typeof value.completed !== 'boolean' || !dateOrNull(value.completedAt) ||
      !integer(value.percent) || value.percent > 100 || !integer(value.lessonsCompleted) || !integer(value.lessonsTotal) ||
      !integer(value.quizzesPassed) || !integer(value.quizzesTotal) || !integer(value.projectsCompleted) || !integer(value.projectsTotal) ||
      typeof value.finalRequired !== 'boolean' || !Array.isArray(value.requirements)) return null;
  let final: LocalCourseCompletionDto['final'] = null;
  if (value.final !== null) {
    const raw = value.final;
    if (!isRecord(raw) || !nonEmpty(raw.id) || !nonEmpty(raw.title) || !integer(raw.passPercent) ||
        typeof raw.passed !== 'boolean' || !(raw.percent === null || (numberValue(raw.percent) && raw.percent <= 100))) return null;
    final = { id: raw.id, title: raw.title, passPercent: raw.passPercent, percent: raw.percent, passed: raw.passed };
  }
  let nextCourse: LocalCourseCompletionDto['nextCourse'] = null;
  if (value.nextCourse !== null) {
    const raw = value.nextCourse;
    if (!isRecord(raw) || !nonEmpty(raw.id) || !nonEmpty(raw.slug) || !nonEmpty(raw.title)) return null;
    nextCourse = { id: raw.id, slug: raw.slug, title: raw.title };
  }
  const requirements: LocalCompletionRequirementDto[] = [];
  for (const entry of value.requirements) {
    if (!isRecord(entry) || !nonEmpty(entry.key) || !nonEmpty(entry.label) || typeof entry.done !== 'boolean' || !nullableString(entry.detail)) return null;
    requirements.push({ key: entry.key, label: entry.label, done: entry.done, detail: entry.detail });
  }
  return {
    courseId: value.courseId,
    courseTitle: value.courseTitle,
    courseSlug: value.courseSlug,
    completed: value.completed,
    completedAt: value.completedAt,
    percent: value.percent,
    lessonsCompleted: value.lessonsCompleted,
    lessonsTotal: value.lessonsTotal,
    quizzesPassed: value.quizzesPassed,
    quizzesTotal: value.quizzesTotal,
    projectsCompleted: value.projectsCompleted,
    projectsTotal: value.projectsTotal,
    final,
    finalRequired: value.finalRequired,
    requirements,
    nextCourse,
  };
}

export class LocalLearningHttpRepository implements LocalLearningHttpPort {
  private readonly basePath: string;
  private readonly fetcher: FetchLike;
  constructor(options: LocalLearningHttpRepositoryOptions = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
    const baseUrl = options.baseUrl ?? '';
    if (baseUrl) {
      let parsed: URL;
      try { parsed = new URL(baseUrl); } catch { throw new Error('Local learning URL must be loopback.'); }
      if (parsed.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(parsed.hostname) || !parsed.port || parsed.username || parsed.password) throw new Error('Local learning URL must be loopback.');
      this.basePath = parsed.origin;
    } else this.basePath = '';
  }
  private async request(path: string, method: 'GET' | 'POST' | 'PUT', body?: Readonly<Record<string, unknown>>): Promise<Result<unknown>> {
    try {
      const response = await this.fetcher(`${this.basePath}${path}`, { method, headers: body ? { Accept: 'application/json', 'Content-Type': 'application/json' } : { Accept: 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}), credentials: 'same-origin', redirect: 'error' });
      if (!response.ok) return err(mapHttpError(response.status));
      const text = await response.text(); if (text.length > 512_000) return err(INVALID_RESPONSE);
      const envelope: unknown = JSON.parse(text);
      return isRecord(envelope) && isRecord(envelope.data) ? ok(envelope.data) : err(INVALID_RESPONSE);
    } catch { return err(NETWORK_ERROR); }
  }
  async listEnrollments(): Promise<Result<LocalEnrollmentListDto>> {
    const response = await this.request('/api/me/enrollments', 'GET'); if (!response.ok) return response;
    const data = response.data;
    if (!isRecord(data) || !Array.isArray(data.items)) return err(INVALID_RESPONSE);
    const items = data.items.map(parseEnrollmentItem);
    return items.some((item) => item === null) ? err(INVALID_RESPONSE) : ok({ items: items as LocalEnrollmentListItemDto[] });
  }
  async enroll(input: { readonly courseId: string; readonly operationId: string }): Promise<Result<LocalEnrollmentReceiptDto>> {
    if (!nonEmpty(input.courseId) || !nonEmpty(input.operationId)) return err(new AppError({ code: 'VALIDATION', messageKey: 'learning.enrollmentInvalid', safeMessage: 'Eğitim ve işlem bilgisi geçersiz.' }));
    const response = await this.request(`/api/courses/${encodeURIComponent(input.courseId)}/enroll`, 'POST', { operationId: input.operationId }); if (!response.ok) return response;
    const value = response.data;
    return isRecord(value) && value.courseId === input.courseId && value.status === 'active' && typeof value.created === 'boolean'
      ? ok({ courseId: input.courseId, status: 'active', created: value.created }) : err(INVALID_RESPONSE);
  }
  async getCourseProgress(courseId: string): Promise<Result<LocalCourseProgressDto>> {
    if (!nonEmpty(courseId)) return err(new AppError({ code: 'VALIDATION', messageKey: 'learning.courseInvalid', safeMessage: 'Eğitim bilgisi geçersiz.' }));
    const response = await this.request(`/api/courses/${encodeURIComponent(courseId)}/progress`, 'GET'); if (!response.ok) return response;
    const data = parseProgress(response.data); return data?.courseId === courseId ? ok(data) : err(INVALID_RESPONSE);
  }
  async getCourseCompletion(courseId: string): Promise<Result<LocalCourseCompletionDto>> {
    if (!nonEmpty(courseId)) return err(new AppError({ code: 'VALIDATION', messageKey: 'learning.courseInvalid', safeMessage: 'Eğitim bilgisi geçersiz.' }));
    const response = await this.request(`/api/courses/${encodeURIComponent(courseId)}/completion`, 'GET'); if (!response.ok) return response;
    const data = parseCompletion(response.data); return data?.courseId === courseId ? ok(data) : err(INVALID_RESPONSE);
  }
  async getLesson(input: { readonly courseId: string; readonly lessonId: string }): Promise<Result<LocalLessonDto>> {    if (!nonEmpty(input.courseId) || !nonEmpty(input.lessonId)) return err(new AppError({ code: 'VALIDATION', messageKey: 'learning.lessonInvalid', safeMessage: 'Ders bilgisi geçersiz.' }));
    const response = await this.request(`/api/courses/${encodeURIComponent(input.courseId)}/lessons/${encodeURIComponent(input.lessonId)}`, 'GET'); if (!response.ok) return response;
    const data = parseLesson(response.data); return data?.course.id === input.courseId && data.lesson.id === input.lessonId ? ok(data) : err(INVALID_RESPONSE);
  }
  async saveLessonProgress(input: { readonly courseId: string; readonly lessonId: string; readonly operationId: string; readonly completedPercent: number; readonly completed: boolean; readonly expectedRevision?: number }): Promise<Result<LocalLessonProgressWriteDto>> {
    if (!nonEmpty(input.courseId) || !nonEmpty(input.lessonId) || !nonEmpty(input.operationId) || !integer(input.completedPercent) || input.completedPercent > 100 ||
        typeof input.completed !== 'boolean' || (input.expectedRevision !== undefined && !integer(input.expectedRevision))) return err(new AppError({ code: 'VALIDATION', messageKey: 'learning.progressInvalid', safeMessage: 'Ders ilerleme bilgisi geçersiz.' }));
    const response = await this.request(`/api/courses/${encodeURIComponent(input.courseId)}/lessons/${encodeURIComponent(input.lessonId)}/progress`, 'PUT', {
      operationId: input.operationId, completedPercent: input.completedPercent, completed: input.completed, ...(input.expectedRevision === undefined ? {} : { expectedRevision: input.expectedRevision }),
    }); if (!response.ok) return response;
    const data = response.data;
    return isRecord(data) && data.courseId === input.courseId && data.lessonId === input.lessonId && integer(data.revision)
      ? ok({ courseId: input.courseId, lessonId: input.lessonId, revision: data.revision }) : err(INVALID_RESPONSE);
  }
}
