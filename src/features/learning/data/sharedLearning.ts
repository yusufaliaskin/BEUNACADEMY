import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '@/contracts/errors';
import type { CompleteLessonOutcome } from '@/contracts/models';
import type { Database, Tables } from '@/data/supabase/database.types';

export type SharedEnrollmentRow = Pick<Tables<'enrollments'>, 'id' | 'profile_id' | 'course_id' | 'enrolled_at' | 'completed_at'>;

type SharedLearningDatabase = { public: {
  Tables: {
    enrollments: { Row: SharedEnrollmentRow; Insert: never; Update: never; Relationships: [] };
    course_bookmarks: { Row: { profile_id: string; course_id: string }; Insert: never; Update: never; Relationships: [] };
    lesson_progress: { Row: Pick<Tables<'lesson_progress'>, 'profile_id' | 'lesson_id' | 'status'>; Insert: never; Update: never; Relationships: [] };
    course_progress: { Row: Tables<'course_progress'>; Insert: never; Update: never; Relationships: [] };
  };
  Views: Record<never, never>;
  Functions: {
    enroll_course_self: { Args: { p_course: string }; Returns: { courseId: string; enrolled: boolean } };
    complete_lesson_self: { Args: { p_lesson: string }; Returns: { lessonId: string; courseId: string } };
  };
} };

export function sharedLearningClient(client: SupabaseClient<Database>): SupabaseClient<SharedLearningDatabase> {
  return client as unknown as SupabaseClient<SharedLearningDatabase>;
}

export async function enrollSharedCourse(
  client: SupabaseClient<Database>, userId: string, courseId: string, signal: AbortSignal,
): Promise<SharedEnrollmentRow> {
  const shared = sharedLearningClient(client);
  const { error } = await shared.rpc('enroll_course_self', { p_course: courseId }).abortSignal(signal);
  if (error) throw error;
  const row = await shared.from('enrollments').select('id,profile_id,course_id,enrolled_at,completed_at')
    .eq('profile_id', userId).eq('course_id', courseId).abortSignal(signal).single();
  if (row.error) throw row.error;
  return row.data;
}

export async function completeSharedLesson(
  client: SupabaseClient<Database>, userId: string, lessonId: string, signal: AbortSignal,
): Promise<CompleteLessonOutcome> {
  const shared = sharedLearningClient(client);
  const prior = await shared.from('lesson_progress').select('status')
    .eq('profile_id', userId).eq('lesson_id', lessonId).abortSignal(signal).maybeSingle();
  if (prior.error) throw prior.error;
  const receipt = await shared.rpc('complete_lesson_self', { p_lesson: lessonId }).abortSignal(signal);
  if (receipt.error) throw receipt.error;
  if (receipt.data?.lessonId !== lessonId || !receipt.data.courseId) {
    throw new AppError({
      code: 'UNKNOWN', messageKey: 'learning.invalidCompleteResponse', safeMessage: 'Ders tamamlama yanıtı doğrulanamadı.',
    });
  }
  const { data, error } = await shared.from('course_progress')
    .select('id,profile_id,course_id,percent,completed_lessons,total_lessons,completed_modules,total_modules,last_lesson_id,last_activity_at,completed_at')
    .eq('profile_id', userId).eq('course_id', receipt.data.courseId).abortSignal(signal).single();
  if (error) throw error;
  return {
    courseProgress: {
      id: data.id, profileId: data.profile_id, courseId: data.course_id, percent: data.percent,
      completedLessons: data.completed_lessons, totalLessons: data.total_lessons, completedModules: data.completed_modules,
      totalModules: data.total_modules, lastLessonId: data.last_lesson_id, lastActivityAt: data.last_activity_at,
      completedAt: data.completed_at,
    },
    alreadyCompleted: prior.data?.status === 'completed',
    xpAwarded: 0,
    courseXpAwarded: 0,
    currentStreak: 0,
  };
}
