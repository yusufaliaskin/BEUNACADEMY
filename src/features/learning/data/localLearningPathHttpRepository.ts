import { AppError, err, ok, type Result } from '@/contracts/errors';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type LearningPathLevel = 'beginner' | 'intermediate' | 'advanced';

export interface LearningPathSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly purpose: string;
  readonly audience: string;
  readonly prerequisites: readonly string[];
  readonly skills: readonly string[];
  readonly nextSteps: string;
  readonly level: LearningPathLevel;
  readonly estimatedMinutes: number;
  readonly position: number;
  readonly courseCount: number;
  readonly completedCourses: number;
  readonly enrolled: boolean;
  readonly percent: number;
}

export interface LearningPathCourse {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string;
  readonly coverKey: string | null;
  readonly difficulty: string;
  readonly estimatedMinutes: number;
  readonly category: { readonly slug: string; readonly name: string };
  readonly completedLessons: number;
  readonly totalLessons: number;
  readonly percent: number;
  readonly completed: boolean;
}

export interface LearningPathDetail extends LearningPathSummary {
  readonly enrollmentStatus: 'active' | 'completed' | null;
  readonly courses: readonly LearningPathCourse[];
}

export interface MyLearningPath extends LearningPathSummary {
  readonly enrollmentStatus: 'active' | 'completed';
  readonly enrolledAt: string;
}

const INVALID_RESPONSE = new AppError({
  code: 'UNKNOWN',
  messageKey: 'learningPath.invalidResponse',
  safeMessage: 'Öğrenme yolu yanıtı okunamadı.',
});
const NETWORK_ERROR = new AppError({
  code: 'NETWORK',
  messageKey: 'learningPath.unavailable',
  safeMessage: 'Öğrenme yollarına şu anda ulaşılamıyor.',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function mapHttpError(status: number): AppError {
  if (status === 401) return new AppError({ code: 'AUTH_REQUIRED', messageKey: 'learningPath.sessionRequired', safeMessage: 'Bu işlem için giriş yapmanız gerekiyor.' });
  if (status === 403) return new AppError({ code: 'FORBIDDEN', messageKey: 'learningPath.forbidden', safeMessage: 'Bu işlem şu anda kullanılamıyor.' });
  if (status === 404) return new AppError({ code: 'NOT_FOUND', messageKey: 'learningPath.notFound', safeMessage: 'Öğrenme yolu bulunamadı.' });
  if (status === 400) return new AppError({ code: 'VALIDATION', messageKey: 'learningPath.invalidInput', safeMessage: 'İstek geçersiz.' });
  return status >= 500 ? NETWORK_ERROR : INVALID_RESPONSE;
}

function parseSummary(value: unknown): LearningPathSummary | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.slug !== 'string' || typeof value.title !== 'string') return null;
  if (typeof value.subtitle !== 'string' || typeof value.description !== 'string') return null;
  const stringList = (raw: unknown): string[] | null => (
    Array.isArray(raw) && raw.every((item) => typeof item === 'string') ? raw as string[] : null
  );
  const prerequisites = stringList(value.prerequisites);
  const skills = stringList(value.skills);
  if (prerequisites === null || skills === null) return null;
  if (typeof value.purpose !== 'string' || typeof value.audience !== 'string' || typeof value.nextSteps !== 'string') return null;
  if (value.level !== 'beginner' && value.level !== 'intermediate' && value.level !== 'advanced') return null;
  if (![value.estimatedMinutes, value.position, value.courseCount, value.completedCourses, value.percent].every(isCount)) return null;
  if (typeof value.enrolled !== 'boolean') return null;
  return {
    id: value.id,
    slug: value.slug,
    title: value.title,
    subtitle: value.subtitle,
    description: value.description,
    purpose: value.purpose,
    audience: value.audience,
    prerequisites,
    skills,
    nextSteps: value.nextSteps,
    level: value.level,
    estimatedMinutes: value.estimatedMinutes as number,
    position: value.position as number,
    courseCount: value.courseCount as number,
    completedCourses: value.completedCourses as number,
    enrolled: value.enrolled,
    percent: value.percent as number,
  };
}

function parseCourse(value: unknown): LearningPathCourse | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.slug !== 'string' || typeof value.title !== 'string') return null;
  if (typeof value.subtitle !== 'string' || typeof value.difficulty !== 'string') return null;
  if (value.coverKey !== null && typeof value.coverKey !== 'string') return null;
  if (!isRecord(value.category) || typeof value.category.slug !== 'string' || typeof value.category.name !== 'string') return null;
  if (![value.estimatedMinutes, value.completedLessons, value.totalLessons, value.percent].every(isCount)) return null;
  if (typeof value.completed !== 'boolean') return null;
  return {
    id: value.id,
    slug: value.slug,
    title: value.title,
    subtitle: value.subtitle,
    coverKey: value.coverKey,
    difficulty: value.difficulty,
    estimatedMinutes: value.estimatedMinutes as number,
    category: { slug: value.category.slug, name: value.category.name },
    completedLessons: value.completedLessons as number,
    totalLessons: value.totalLessons as number,
    percent: value.percent as number,
    completed: value.completed,
  };
}

export interface LocalLearningPathPort {
  list(): Promise<Result<readonly LearningPathSummary[]>>;
  get(slugOrId: string): Promise<Result<LearningPathDetail>>;
  enroll(pathId: string): Promise<Result<{ readonly pathId: string }>>;
  listMine(): Promise<Result<readonly MyLearningPath[]>>;
}

/** Learning path reads/writes over the local authority's same-origin (or in-process) fetcher. */
export class LocalLearningPathHttpRepository implements LocalLearningPathPort {
  private readonly fetcher: FetchLike;

  constructor(options: { readonly fetcher?: FetchLike } = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
  }

  private async request(path: string, init: RequestInit): Promise<Result<Record<string, unknown>>> {
    try {
      const response = await this.fetcher(path, {
        credentials: 'same-origin',
        redirect: 'error',
        ...init,
        headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      });
      if (!response.ok) return err(mapHttpError(response.status));
      const text = await response.text();
      if (text.length > 512_000) return err(INVALID_RESPONSE);
      const payload: unknown = JSON.parse(text);
      if (!isRecord(payload) || !isRecord(payload.data)) return err(INVALID_RESPONSE);
      return ok(payload.data);
    } catch {
      return err(NETWORK_ERROR);
    }
  }

  async list(): Promise<Result<readonly LearningPathSummary[]>> {
    const response = await this.request('/api/public/learning-paths', { method: 'GET' });
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items = response.data.items.map(parseSummary);
    return items.some((item) => item === null) ? err(INVALID_RESPONSE) : ok(items as LearningPathSummary[]);
  }

  async get(slugOrId: string): Promise<Result<LearningPathDetail>> {
    if (!/^[a-z0-9-]{1,100}$/.test(slugOrId)) {
      return err(new AppError({ code: 'VALIDATION', messageKey: 'learningPath.invalidSlug', safeMessage: 'Öğrenme yolu adresi geçersiz.', retryable: false }));
    }
    const response = await this.request(`/api/public/learning-paths/${encodeURIComponent(slugOrId)}`, { method: 'GET' });
    if (!response.ok) return response;
    const summary = parseSummary(response.data);
    const status = response.data.enrollmentStatus;
    if (!summary || (status !== null && status !== 'active' && status !== 'completed') || !Array.isArray(response.data.courses)) {
      return err(INVALID_RESPONSE);
    }
    const courses = response.data.courses.map(parseCourse);
    if (courses.some((course) => course === null)) return err(INVALID_RESPONSE);
    return ok({ ...summary, enrollmentStatus: status, courses: courses as LearningPathCourse[] });
  }

  async enroll(pathId: string): Promise<Result<{ readonly pathId: string }>> {
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(pathId)) return err(INVALID_RESPONSE);
    const response = await this.request(`/api/learning-paths/${encodeURIComponent(pathId)}/enroll`, {
      method: 'POST',
      body: JSON.stringify({ operationId: `path-enroll-${pathId}-${Date.now()}` }),
    });
    if (!response.ok) return response;
    return response.data.pathId === pathId ? ok({ pathId }) : err(INVALID_RESPONSE);
  }

  async listMine(): Promise<Result<readonly MyLearningPath[]>> {
    const response = await this.request('/api/me/learning-paths', { method: 'GET' });
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items: MyLearningPath[] = [];
    for (const raw of response.data.items) {
      const summary = parseSummary(raw);
      if (!summary || !isRecord(raw)) return err(INVALID_RESPONSE);
      if (raw.enrollmentStatus !== 'active' && raw.enrollmentStatus !== 'completed') return err(INVALID_RESPONSE);
      if (typeof raw.enrolledAt !== 'string') return err(INVALID_RESPONSE);
      items.push({ ...summary, enrollmentStatus: raw.enrollmentStatus, enrolledAt: raw.enrolledAt });
    }
    return ok(items);
  }
}
