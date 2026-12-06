import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/config/env';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { CourseListQuery, PaginatedResult } from '@/contracts/models';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';
import {
  isCourseDifficulty,
  type PublicCatalogCategory,
  type PublicCatalogCourseDetail,
  type PublicCatalogCourseSummary,
  type PublicCatalogRepository,
} from './publicCatalogRepository';

const courseFields = 'id,slug,title,subtitle,description,cover_key,difficulty,language,estimated_minutes,category_slug,category_name';

type CatalogRow = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  cover_key: string | null;
  difficulty: string;
  language: string;
  estimated_minutes: number | null;
  category_slug: string | null;
  category_name: string | null;
  published: boolean;
  published_at: string | null;
  search_vector: string | null;
};

type ReadRelation<Row> = { Row: Row; Relationships: [] };

function publicCoverUrl(coverKey: string | null): string | null {
  if (!coverKey) return null;
  const base = env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  return base ? `${base}/storage/v1/object/public/course-covers/${coverKey}` : null;
}

export type SharedCatalogDatabase = {
  public: {
    Tables: {
      categories: ReadRelation<{ slug: string; name: string; position: number }> & { Insert: never; Update: never };
      course_modules: ReadRelation<{
        id: string; course_id: string; name: string; description: string | null; position: number;
      }> & { Insert: never; Update: never };
      lessons: ReadRelation<{
        id: string; module_id: string; title: string; position: number;
      }> & { Insert: never; Update: never };
    };
    Views: { v_course_catalog: ReadRelation<CatalogRow> };
    Functions: Record<never, never>;
  };
};

type SharedClient = SupabaseClient<SharedCatalogDatabase>;

function getSharedCatalogClient(): Result<SharedClient> {
  const client = getSupabaseClient();
  // The existing singleton targets the same project. This adapter uses the
  // read-only projection from the web-owned migrations during the cutover.
  return client.ok ? ok(client.data as unknown as SharedClient) : client;
}

function mapCourse(row: Pick<CatalogRow,
  'id' | 'slug' | 'title' | 'subtitle' | 'description' | 'cover_key' | 'difficulty' |
  'language' | 'estimated_minutes' | 'category_slug' | 'category_name'
>): PublicCatalogCourseSummary {
  if (!isCourseDifficulty(row.difficulty)) {
    throw new AppError({
      code: 'UNKNOWN',
      messageKey: 'catalog.invalidResponse',
      safeMessage: 'Katalog yanıtı okunamadı.',
    });
  }
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    coverKey: row.cover_key,
    coverUrl: publicCoverUrl(row.cover_key),
    difficulty: row.difficulty,
    language: row.language,
    estimatedMinutes: row.estimated_minutes,
    category: row.category_slug && row.category_name
      ? { slug: row.category_slug, name: row.category_name } : null,
  };
}

function invalidQuery(): AppError {
  return new AppError({ code: 'VALIDATION', messageKey: 'catalog.invalidQuery', safeMessage: 'Arama ölçütü geçersiz.' });
}

/** Canonical Supabase browse surface. Only published metadata is queried. */
export class SharedPublicCatalogRepository implements PublicCatalogRepository {
  constructor(private readonly resolveClient: () => Result<SharedClient> = getSharedCatalogClient) {}

  async listCategories(): Promise<Result<readonly PublicCatalogCategory[]>> {
    return this.read(async (client) => {
      const { data, error } = await client.from('categories').select('slug,name')
        .order('position').order('slug');
      if (error) throw error;
      return data;
    });
  }

  async listCourses(options: CourseListQuery = {}): Promise<Result<PaginatedResult<PublicCatalogCourseSummary>>> {
    const offset = Number(options.cursor ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) return err(invalidQuery());
    const limit = Math.min(50, Math.max(1, Math.trunc(options.limit ?? 20)));
    if (!Number.isFinite(limit) || !Number.isSafeInteger(offset + limit)) return err(invalidQuery());

    return this.read(async (client) => {
      let request = client.from('v_course_catalog').select(courseFields).eq('published', true);
      if (options.category) request = request.eq('category_slug', options.category);
      if (options.difficulty) request = request.eq('difficulty', options.difficulty);
      if (options.query?.trim()) {
        request = request.textSearch('search_vector', options.query.trim(), { config: 'simple', type: 'websearch' });
      }
      if (options.sort === 'liked') {
        request = request
          .order('like_count', { ascending: false, nullsFirst: false })
          .order('published_at', { ascending: false, nullsFirst: false });
      } else if (options.sort === 'duration') request = request.order('estimated_minutes', { nullsFirst: false });
      else if (options.sort === 'title') request = request.order('title');
      else request = request.order('published_at', { ascending: false, nullsFirst: false });

      const { data, error } = await request.order('id').range(offset, offset + limit);
      if (error) throw error;
      const hasMore = data.length > limit;
      return {
        items: data.slice(0, limit).map(mapCourse),
        nextCursor: hasMore ? String(offset + limit) : null,
        hasMore,
      };
    });
  }

  async getCourse(slug: string): Promise<Result<PublicCatalogCourseDetail>> {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) return err(invalidQuery());
    return this.read(async (client) => {
      const { data: course, error } = await client.from('v_course_catalog').select(courseFields)
        .eq('published', true).eq('slug', slug).maybeSingle();
      if (error) throw error;
      if (!course) {
        throw new AppError({ code: 'NOT_FOUND', messageKey: 'catalog.notFound', safeMessage: 'Eğitim bulunamadı.' });
      }
      const { data: modules, error: moduleError } = await client.from('course_modules')
        .select('id,course_id,name,description,position').eq('course_id', course.id).order('position').order('id');
      if (moduleError) throw moduleError;
      if (modules.length === 0) return { ...mapCourse(course), modules: [] };

      const { data: lessons, error: lessonError } = await client.from('lessons')
        .select('id,module_id,title,position').in('module_id', modules.map(({ id }) => id)).order('position').order('id');
      if (lessonError) throw lessonError;
      return {
        ...mapCourse(course),
        modules: modules.map((module) => ({
          id: module.id, courseId: module.course_id, title: module.name,
          description: module.description, position: module.position,
          lessons: lessons.filter((lesson) => lesson.module_id === module.id).map((lesson) => ({
            id: lesson.id, moduleId: lesson.module_id, title: lesson.title, position: lesson.position,
          })),
        })),
      };
    });
  }

  private async read<T>(query: (client: SharedClient) => Promise<T>): Promise<Result<T>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    try {
      return ok(await query(client.data));
    } catch (error) {
      return err(error instanceof AppError ? error : mapSupabaseError(error));
    }
  }
}

