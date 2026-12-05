import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { Database } from '@/data/supabase/database.types';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';
import { env } from '@/config/env';

export interface CourseLikeSnapshot {
  readonly courseId: string;
  readonly liked: boolean;
  readonly likeCount: number;
}

export interface LikedCourseSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly coverKey: string | null;
  readonly coverUrl: string | null;
  readonly difficulty: 'beginner' | 'intermediate' | 'advanced';
  readonly language: string;
  readonly estimatedMinutes: number | null;
  readonly categoryName: string | null;
}

const CATALOG_FIELDS = 'id,slug,title,subtitle,cover_key,difficulty,language,estimated_minutes,category_name';

function coverUrl(coverKey: string | null): string | null {
  const base = env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  return base && coverKey ? `${base}/storage/v1/object/public/course-covers/${coverKey}` : null;
}

function asError(caught: unknown): AppError {
  return mapSupabaseError(caught);
}

export class SupabaseCourseLikeRepository {
  constructor(private readonly client?: SupabaseClient<Database>) {}

  private resolveClient(): Result<SupabaseClient<Database>> {
    return this.client ? ok(this.client) : getSupabaseClient();
  }

  async listCounts(): Promise<Result<Readonly<Record<string, number>>>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    try {
      const { data, error } = await (clientRes.data as unknown as {
        from(table: string): { select(columns: string): PromiseLike<{ data: unknown; error: unknown }> };
      }).from('course_like_counts').select('course_id,like_count');
      if (error) throw error;
      const counts: Record<string, number> = {};
      for (const row of (Array.isArray(data) ? data : []) as { course_id: string; like_count: number }[]) {
        counts[row.course_id] = Number(row.like_count) || 0;
      }
      return ok(counts);
    } catch (caught) {
      const mapped = asError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async listMine(): Promise<Result<readonly string[]>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    try {
      const { data: session } = await clientRes.data.auth.getSession();
      if (!session.session) return ok([]);
      const { data, error } = await (clientRes.data as unknown as {
        from(table: string): { select(columns: string): PromiseLike<{ data: unknown; error: unknown }> };
      }).from('course_likes').select('course_id');
      if (error) throw error;
      return ok((Array.isArray(data) ? data : []).map((row) => String((row as { course_id: string }).course_id)));
    } catch (caught) {
      const mapped = asError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async setLike(courseId: string, liked: boolean): Promise<Result<CourseLikeSnapshot>> {
    if (!courseId.trim()) {
      return err(new AppError({ code: 'VALIDATION', messageKey: 'likes.invalidCourse', safeMessage: 'Geçersiz kurs.' }));
    }
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    try {
      const { data, error } = await clientRes.data.rpc('api_set_course_like' as never, {
        p_course_id: courseId,
        p_liked: liked,
      } as never);
      if (error) throw error;
      const payload = (data ?? {}) as { liked?: boolean; likeCount?: number };
      return ok({ courseId, liked: Boolean(payload.liked), likeCount: Number(payload.likeCount) || 0 });
    } catch (caught) {
      const mapped = asError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async listLikedCourses(): Promise<Result<readonly LikedCourseSummary[]>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    try {
      const { data: session } = await clientRes.data.auth.getSession();
      if (!session.session) return ok([]);
      const { data: likes, error: likeError } = await (clientRes.data as unknown as {
        from(table: string): { select(columns: string): PromiseLike<{ data: unknown; error: unknown }> };
      }).from('course_likes').select('course_id');
      if (likeError) throw likeError;
      const ids = (Array.isArray(likes) ? likes : []).map((row) => String((row as { course_id: string }).course_id));
      if (!ids.length) return ok([]);
      const { data, error } = await (clientRes.data as unknown as {
        from(table: string): {
          select(columns: string): {
            in(column: string, values: readonly string[]): {
              eq(column: string, value: unknown): PromiseLike<{ data: unknown; error: unknown }>;
            };
          };
        };
      }).from('v_course_catalog').select(CATALOG_FIELDS).in('id', ids).eq('published', true);
      if (error) throw error;
      return ok(((Array.isArray(data) ? data : []) as {
        id: string; slug: string; title: string; subtitle: string | null; cover_key: string | null;
        difficulty: 'beginner' | 'intermediate' | 'advanced'; language: string;
        estimated_minutes: number | null; category_name: string | null;
      }[]).map((row) => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        subtitle: row.subtitle,
        coverKey: row.cover_key,
        coverUrl: coverUrl(row.cover_key),
        difficulty: row.difficulty,
        language: row.language,
        estimatedMinutes: row.estimated_minutes,
        categoryName: row.category_name,
      })));
    } catch (caught) {
      const mapped = asError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
