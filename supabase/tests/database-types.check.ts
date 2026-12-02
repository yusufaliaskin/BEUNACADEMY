import { createClient } from '@supabase/supabase-js';
import type { Database, Tables, Views } from '../../src/data/supabase/database.types';

/**
 * Compile-time verification that `Database` satisfies `@supabase/supabase-js` v2 generics
 * for tables, safe views, and caller-checked RPCs.
 */
export function verifyTypedSupabaseClient(url: string, anonKey: string) {
  const client = createClient<Database>(url, anonKey);

  const coursesQuery = client
    .from('courses')
    .select('id, slug, title, published, content_version')
    .eq('published', true);

  const optionsViewQuery = client
    .from('answer_options_view')
    .select('id, question_id, label, position');

  const statsViewQuery = client
    .from('course_stats')
    .select('course_id, module_count, lesson_count, lesson_minutes');

  const enrollRpc = client.rpc('enroll_in_course', { p_course_id: 'course-ai-101' });
  const enrollV2Rpc = client.rpc('enroll_in_course_v2', {
    p_course_id: 'course-ai-101',
    p_operation_id: 'op-1',
  });
  const submitQuizRpc = client.rpc('submit_quiz_verified', {
    p_quiz_id: 'quiz-ai-basics',
    p_quiz_version: 1,
    p_client_attempt_id: 'att-1',
    p_request_hash: 'abc',
    p_answers: {},
  });
  const readReceiptRpc = client.rpc('read_verified_receipt', { p_client_attempt_id: 'att-1' });
  const completeLessonV2Rpc = client.rpc('complete_lesson_v2', {
    p_lesson_id: 'lesson-ai-intro',
    p_operation_id: 'op-2',
  });
  const markStartedV2Rpc = client.rpc('mark_lesson_started_v2', {
    p_lesson_id: 'lesson-ai-intro',
    p_operation_id: 'op-start-1',
  });
  const saveVideoV2Rpc = client.rpc('save_video_position_v2', {
    p_lesson_id: 'lesson-ai-intro',
    p_position_seconds: 30,
    p_revision: 2,
    p_last_position_json: null,
  });
  const bookmarkV2Rpc = client.rpc('set_bookmark_v2', {
    p_item_type: 'course',
    p_item_id: 'course-ai-101',
    p_desired_state: true,
    p_expected_revision: 0,
    p_operation_id: 'op-3',
  });
  const streakRpc = client.rpc('current_streak', { p_profile: '11111111-1111-4111-8111-111111111111' });

  const _courseRowCheck: Tables<'courses'> | null = null;
  const _optionViewCheck: Views<'answer_options_view'> | null = null;

  return {
    coursesQuery,
    optionsViewQuery,
    statsViewQuery,
    enrollRpc,
    enrollV2Rpc,
    submitQuizRpc,
    readReceiptRpc,
    completeLessonV2Rpc,
    markStartedV2Rpc,
    saveVideoV2Rpc,
    bookmarkV2Rpc,
    streakRpc,
    _courseRowCheck,
    _optionViewCheck,
  };
}
