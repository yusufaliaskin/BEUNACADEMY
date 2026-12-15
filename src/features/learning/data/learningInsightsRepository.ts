import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';
import { AppError } from '@/contracts/errors';

export interface HistoryItem {
  readonly lessonId: string;
  readonly lessonTitle: string;
  readonly courseId: string;
  readonly courseTitle: string;
  readonly status: string;
  readonly updatedAt: string;
}

export interface LearningStats {
  readonly enrolledCourses: number;
  readonly activeCourses: number;
  readonly completedCourses: number;
  readonly averagePercent: number;
  readonly completedLessons: number;
  readonly inProgressLessons: number;
  readonly quizAttempts: number;
  readonly finalAttempts: number;
}

function client(): SupabaseClient | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient) : null;
}

export async function getLearningHistory(userId: string): Promise<HistoryItem[]> {
  const c = client();
  if (!c) return [];
  const progress = await c
    .from('lesson_progress')
    .select('lesson_id,status,updated_at')
    .eq('profile_id', userId)
    .order('updated_at', { ascending: false })
    .limit(200);
  if (progress.error) throw progress.error;
  const rows = (progress.data ?? []) as { lesson_id: string; status: string; updated_at: string }[];
  if (rows.length === 0) return [];
  const lessonIds = [...new Set(rows.map((row) => row.lesson_id))];
  const lessons = await c.from('lessons').select('id,title,module_id').in('id', lessonIds);
  if (lessons.error) throw lessons.error;
  const lessonRows = (lessons.data ?? []) as { id: string; title: string; module_id: string }[];
  const moduleIds = [...new Set(lessonRows.map((row) => row.module_id))];
  const modules = moduleIds.length ? await c.from('course_modules').select('id,course_id').in('id', moduleIds) : { data: [], error: null };
  if (modules.error) throw modules.error;
  const moduleRows = (modules.data ?? []) as { id: string; course_id: string }[];
  const courseIds = [...new Set(moduleRows.map((row) => row.course_id))];
  const courses = courseIds.length ? await c.from('courses').select('id,title').in('id', courseIds) : { data: [], error: null };
  if (courses.error) throw courses.error;
  const courseRows = (courses.data ?? []) as { id: string; title: string }[];
  const lessonMap = new Map(lessonRows.map((lesson) => [lesson.id, lesson]));
  const moduleCourse = new Map(moduleRows.map((module) => [module.id, module.course_id]));
  const courseTitle = new Map(courseRows.map((course) => [course.id, course.title]));
  return rows.flatMap((row) => {
    const lesson = lessonMap.get(row.lesson_id);
    const courseId = lesson ? moduleCourse.get(lesson.module_id) : undefined;
    const title = courseId ? courseTitle.get(courseId) : undefined;
    return lesson && courseId && title
      ? [{
          lessonId: lesson.id, lessonTitle: lesson.title, courseId,
          courseTitle: title, status: row.status, updatedAt: row.updated_at,
        }]
      : [];
  });
}

function statsUnavailable(table: string, causeCode?: string): AppError {
  return new AppError({
    code: 'UNKNOWN', messageKey: 'learning.statsUnavailable',
    safeMessage: 'İstatistikler şu anda yüklenemedi. Lütfen tekrar deneyin.',
    retryable: true, causeCode, details: { table },
  });
}

export async function getLearningStats(userId: string): Promise<LearningStats> {
  const c = client();
  if (!c) throw statsUnavailable('client', 'SUPABASE_UNAVAILABLE');
  const [enrollments, courseProgress, lessonProgress, quizAttempts, finalAttempts] = await Promise.all([
    c.from('enrollments').select('id', { count: 'exact', head: true }).eq('profile_id', userId),
    c.from('course_progress').select('percent,completed_at').eq('profile_id', userId),
    c.from('lesson_progress').select('status').eq('profile_id', userId),
    c.from('quiz_attempts').select('id', { count: 'exact', head: true }).eq('profile_id', userId),
    c.from('final_attempts').select('id', { count: 'exact', head: true }).eq('profile_id', userId),
  ]);
  const checks: readonly (readonly [string, { error: { code?: string } | null }])[] = [
    ['enrollments', enrollments], ['course_progress', courseProgress], ['lesson_progress', lessonProgress],
    ['quiz_attempts', quizAttempts], ['final_attempts', finalAttempts],
  ];
  for (const [table, result] of checks) {
    if (result.error) throw statsUnavailable(table, typeof result.error.code === 'string' ? result.error.code : undefined);
  }
  const progressRows = (courseProgress.data ?? []) as { percent: number; completed_at: string | null }[];
  const lessonRows = (lessonProgress.data ?? []) as { status: string }[];
  const completedCourses = progressRows.filter((row) => Boolean(row.completed_at)).length;
  const averagePercent = progressRows.length
    ? Math.round(progressRows.reduce((total, row) => total + Number(row.percent ?? 0), 0) / progressRows.length)
    : 0;
  return {
    enrolledCourses: enrollments.count ?? 0,
    activeCourses: progressRows.length - completedCourses,
    completedCourses,
    averagePercent,
    completedLessons: lessonRows.filter((row) => row.status === 'completed').length,
    inProgressLessons: lessonRows.filter((row) => row.status === 'in_progress').length,
    quizAttempts: quizAttempts.count ?? 0,
    finalAttempts: finalAttempts.count ?? 0,
  };
}
