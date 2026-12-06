import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';

export interface SavedLesson {
  readonly lessonId: string;
  readonly courseId: string;
  readonly lessonTitle: string;
  readonly courseTitle: string;
  readonly createdAt: string;
}

const bookmarkCache = new Map<string, { readonly at: number; readonly value: boolean }>();
const BOOKMARK_TTL_MS = 10_000;

function bookmarkKey(userId: string, lessonId: string): string {
  return `${userId}:${lessonId}`;
}

export function resetLessonBookmarkCacheForTests(): void {
  bookmarkCache.clear();
}

function client(): SupabaseClient | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient) : null;
}

export async function isLessonBookmarked(userId: string, lessonId: string): Promise<boolean> {
  const cached = bookmarkCache.get(bookmarkKey(userId, lessonId));
  if (cached && Date.now() - cached.at < BOOKMARK_TTL_MS) return cached.value;
  const c = client();
  if (!c) return false;
  const { data, error } = await c
    .from('lesson_bookmarks')
    .select('lesson_id')
    .eq('profile_id', userId)
    .eq('lesson_id', lessonId)
    .maybeSingle();
  if (error) throw error;
  const value = Boolean(data);
  bookmarkCache.set(bookmarkKey(userId, lessonId), { at: Date.now(), value });
  return value;
}

export async function setLessonBookmark(input: {
  userId: string; lessonId: string; courseId: string; saved: boolean;
}): Promise<void> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  if (input.saved) {
    const { error } = await c.from('lesson_bookmarks').upsert(
      { profile_id: input.userId, lesson_id: input.lessonId, course_id: input.courseId },
      { onConflict: 'profile_id,lesson_id', ignoreDuplicates: true },
    );
    if (error) throw error;
    bookmarkCache.set(bookmarkKey(input.userId, input.lessonId), { at: Date.now(), value: true });
    return;
  }
  const { error } = await c
    .from('lesson_bookmarks')
    .delete()
    .eq('profile_id', input.userId)
    .eq('lesson_id', input.lessonId);
  if (error) throw error;
  bookmarkCache.set(bookmarkKey(input.userId, input.lessonId), { at: Date.now(), value: false });
}

export async function listLessonBookmarks(userId: string): Promise<SavedLesson[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c
    .from('lesson_bookmarks')
    .select('lesson_id,course_id,created_at')
    .eq('profile_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as { lesson_id: string; course_id: string; created_at: string }[];
  if (rows.length === 0) return [];
  const lessonIds = [...new Set(rows.map((row) => row.lesson_id))];
  const courseIds = [...new Set(rows.map((row) => row.course_id))];
  const [lessons, courses] = await Promise.all([
    c.from('lessons').select('id,title').in('id', lessonIds),
    c.from('courses').select('id,title').in('id', courseIds),
  ]);
  if (lessons.error) throw lessons.error;
  if (courses.error) throw courses.error;
  const lessonMap = new Map(((lessons.data ?? []) as { id: string; title: string }[]).map((lesson) => [lesson.id, lesson.title]));
  const courseMap = new Map(((courses.data ?? []) as { id: string; title: string }[]).map((course) => [course.id, course.title]));
  return rows.flatMap((row) => {
    const lessonTitle = lessonMap.get(row.lesson_id);
    const courseTitle = courseMap.get(row.course_id);
    return lessonTitle && courseTitle
      ? [{ lessonId: row.lesson_id, courseId: row.course_id, lessonTitle, courseTitle, createdAt: row.created_at }]
      : [];
  });
}
