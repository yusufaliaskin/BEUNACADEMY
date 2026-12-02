import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { CourseListQuery, PaginatedResult } from '@/contracts/models';
import { LessonBlockManifestSchema } from '../../../../content/catalog.schema';
import {
  isCourseDifficulty,
  isCourseSortOption,
  type PublicCatalogCategory,
  type PublicCatalogCourseDetail,
  type PublicCatalogCourseSummary,
  type PublicCatalogModuleHeader,
  type PublicCatalogRepository,
  type PublicCoursePreview,
} from './publicCatalogRepository';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
export interface LocalCatalogHttpRepositoryOptions { readonly baseUrl?: string; readonly fetcher?: FetchLike; }

const SAFE_NETWORK_ERROR = new AppError({ code: 'NETWORK', messageKey: 'catalog.localUnavailable', safeMessage: 'Katalog şu anda yüklenemiyor.' });
const SAFE_INVALID_RESPONSE = new AppError({ code: 'UNKNOWN', messageKey: 'catalog.invalidResponse', safeMessage: 'Katalog yanıtı okunamadı.' });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nullableString(value: unknown): string | null | undefined {
  return value === null || typeof value === 'string' ? value : undefined;
}

function parseSummary(value: unknown): PublicCatalogCourseSummary | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.slug !== 'string' ||
      typeof value.title !== 'string' || !isCourseDifficulty(value.difficulty) || typeof value.language !== 'string') return null;
  const subtitle = nullableString(value.subtitle);
  const description = nullableString(value.description);
  const coverKey = nullableString(value.coverKey);
  const estimatedMinutes: number | null | undefined = value.estimatedMinutes === null
    ? null
    : typeof value.estimatedMinutes === 'number' && Number.isInteger(value.estimatedMinutes)
      ? value.estimatedMinutes
      : undefined;
  let category: PublicCatalogCategory | null = null;
  if (value.category !== null) {
    if (!isRecord(value.category) || typeof value.category.name !== 'string' || typeof value.category.slug !== 'string') return null;
    category = { name: value.category.name, slug: value.category.slug };
  }
  if (subtitle === undefined || description === undefined || coverKey === undefined || estimatedMinutes === undefined) return null;
  return { id: value.id, slug: value.slug, title: value.title, subtitle, description, coverKey, difficulty: value.difficulty, language: value.language, estimatedMinutes, category };
}

function parseDetail(value: unknown): PublicCatalogCourseDetail | null {
  const summary = parseSummary(value);
  if (!summary || !isRecord(value) || !Array.isArray(value.modules)) return null;
  const modules: PublicCatalogModuleHeader[] = [];
  for (const item of value.modules) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.courseId !== 'string' || typeof item.title !== 'string' ||
        !(item.description === null || typeof item.description === 'string') || !Number.isInteger(item.position) || !Array.isArray(item.lessons)) return null;
    const lessons = [];
    for (const lesson of item.lessons) {
      if (!isRecord(lesson) || typeof lesson.id !== 'string' || typeof lesson.moduleId !== 'string' || typeof lesson.title !== 'string' || !Number.isInteger(lesson.position)) return null;
      lessons.push({ id: lesson.id, moduleId: lesson.moduleId, title: lesson.title, position: lesson.position as number });
    }
    modules.push({ id: item.id, courseId: item.courseId, title: item.title, description: item.description, position: item.position as number, lessons });
  }
  return { ...summary, modules };
}

function normalizeSearch(value: string): string { return value.trim().toLocaleLowerCase('tr-TR'); }

/** GET-only client for the explicitly enabled local Metro proxy. */
export class LocalCatalogHttpRepository implements PublicCatalogRepository {
  private allCoursesRequest: Promise<Result<readonly PublicCatalogCourseSummary[]>> | null = null;
  private readonly basePath: string;

  private readonly fetcher: FetchLike;

  constructor(options: LocalCatalogHttpRepositoryOptions | string = {}) {
    const baseUrl = typeof options === 'string' ? options : options.baseUrl ?? '';
    const injectedFetcher = typeof options === 'string' ? undefined : options.fetcher;
    this.fetcher = injectedFetcher ?? ((input, init) => globalThis.fetch(input, init));
    if (baseUrl) {
      let parsed: URL;
      try { parsed = new URL(baseUrl); } catch { throw new Error('Local catalog URL must be loopback.'); }
      if (parsed.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(parsed.hostname) || !parsed.port || parsed.username || parsed.password) {
        throw new Error('Local catalog URL must be loopback.');
      }
      this.basePath = parsed.origin;
    } else this.basePath = '';
  }

  private async get(path: string): Promise<Result<unknown>> {
    try {
      const response = await this.fetcher(`${this.basePath}${path}`, { method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', redirect: 'error' });
      if (!response.ok) return err(response.status === 404
        ? new AppError({ code: 'NOT_FOUND', messageKey: 'catalog.notFound', safeMessage: 'Eğitim bulunamadı.' })
        : response.status >= 500 ? SAFE_NETWORK_ERROR : SAFE_INVALID_RESPONSE);
      const text = await response.text();
      if (text.length > 512_000) return err(SAFE_INVALID_RESPONSE);
      const body: unknown = JSON.parse(text);
      return ok(body);
    } catch { return err(SAFE_NETWORK_ERROR); }
  }

  private loadAllCourses(): Promise<Result<readonly PublicCatalogCourseSummary[]>> {
    if (this.allCoursesRequest) return this.allCoursesRequest;
    this.allCoursesRequest = (async () => {
      const response = await this.get('/api/public/catalog');
      if (!response.ok) return response;
      if (!isRecord(response.data) || !Array.isArray(response.data.data)) return err(SAFE_INVALID_RESPONSE);
      const parsed = response.data.data.map(parseSummary);
      if (parsed.some((item) => item === null)) return err(SAFE_INVALID_RESPONSE);
      return ok(parsed as PublicCatalogCourseSummary[]);
    })().finally(() => { this.allCoursesRequest = null; });
    return this.allCoursesRequest;
  }

  async listCategories(): Promise<Result<readonly PublicCatalogCategory[]>> {
    const courses = await this.loadAllCourses();
    if (!courses.ok) return courses;
    const seen = new Set<string>();
    const categories: PublicCatalogCategory[] = [];
    for (const course of courses.data) if (course.category && !seen.has(course.category.slug)) {
      seen.add(course.category.slug);
      categories.push(course.category);
    }
    return ok(categories);
  }

  async listCourses(query: CourseListQuery = {}): Promise<Result<PaginatedResult<PublicCatalogCourseSummary>>> {
    const loaded = await this.loadAllCourses();
    if (!loaded.ok) return loaded;
    let rows = [...loaded.data];
    const term = normalizeSearch(query.query ?? '');
    if (term) rows = rows.filter((course) => normalizeSearch([course.title, course.subtitle ?? '', course.description ?? '', course.category?.name ?? ''].join(' ')).includes(term));
    if (query.category) rows = rows.filter((course) => course.category?.slug === query.category || course.category?.name === query.category);
    if (query.difficulty && isCourseDifficulty(query.difficulty)) rows = rows.filter((course) => course.difficulty === query.difficulty);
    if (query.sort && !isCourseSortOption(query.sort)) return err(new AppError({ code: 'VALIDATION', messageKey: 'catalog.invalidQuery', safeMessage: 'Arama ölçütü geçersiz.' }));
    if (query.sort === 'title') rows.sort((a, b) => a.title.localeCompare(b.title, 'tr'));
    if (query.sort === 'duration') rows.sort((a, b) => (a.estimatedMinutes ?? Number.MAX_SAFE_INTEGER) - (b.estimatedMinutes ?? Number.MAX_SAFE_INTEGER));
    // The server's canonical order is preserved for newest; its DTO has no dates.
    const limit = Math.max(1, Math.min(50, Math.floor(query.limit ?? 20)));
    const offset = Math.max(0, Number.parseInt(query.cursor ?? '0', 10) || 0);
    const items = rows.slice(offset, offset + limit);
    const next = offset + limit < rows.length ? String(offset + limit) : null;
    return ok({ items, nextCursor: next, hasMore: next !== null });
  }

  async getCourse(slug: string): Promise<Result<PublicCatalogCourseDetail>> {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) return err(new AppError({ code: 'VALIDATION', messageKey: 'catalog.invalidSlug', safeMessage: 'Eğitim adresi geçersiz.' }));
    const response = await this.get(`/api/public/courses/${encodeURIComponent(slug)}`);
    if (!response.ok) return response;
    if (!isRecord(response.data)) return err(SAFE_INVALID_RESPONSE);
    const detail = parseDetail(response.data.data);
    return detail ? ok(detail) : err(SAFE_INVALID_RESPONSE);
  }

  async getPreview(slug: string): Promise<Result<PublicCoursePreview>> {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) return err(new AppError({ code: 'VALIDATION', messageKey: 'catalog.invalidSlug', safeMessage: 'Eğitim adresi geçersiz.' }));
    const response = await this.get(`/api/public/courses/${encodeURIComponent(slug)}/preview`);
    if (!response.ok) return response;
    if (!isRecord(response.data) || !isRecord(response.data.data)) return err(SAFE_INVALID_RESPONSE);
    const dto = response.data.data;
    if (typeof dto.courseId !== 'string' || dto.courseSlug !== slug || typeof dto.available !== 'boolean' || !Array.isArray(dto.blocks)) return err(SAFE_INVALID_RESPONSE);
    const blocks = dto.blocks.map((block) => LessonBlockManifestSchema.safeParse(block));
    if (blocks.some((block) => !block.success || block.data.type === 'image')) return err(SAFE_INVALID_RESPONSE);
    if (!dto.available) {
      if (dto.lesson !== null || blocks.length !== 0) return err(SAFE_INVALID_RESPONSE);
      return ok({ courseId: dto.courseId, courseSlug: slug, available: false, lesson: null, blocks: [] });
    }
    const lesson = dto.lesson;
    if (!isRecord(lesson) || typeof lesson.id !== 'string' || typeof lesson.title !== 'string' ||
        (lesson.type !== 'reading' && lesson.type !== 'practice') || !Number.isInteger(lesson.position) ||
        !Number.isInteger(lesson.estimatedMinutes)) return err(SAFE_INVALID_RESPONSE);
    return ok({ courseId: dto.courseId, courseSlug: slug, available: true,
      lesson: { id: lesson.id, title: lesson.title, type: lesson.type, position: lesson.position as number, estimatedMinutes: lesson.estimatedMinutes as number },
      blocks: blocks.flatMap((block) => block.success ? [block.data] : []) });
  }
}
