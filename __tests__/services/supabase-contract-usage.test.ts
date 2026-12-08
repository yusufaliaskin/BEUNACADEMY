import fs from 'node:fs';
import path from 'node:path';

/**
 * Contract drift guard for the Supabase cutover (S3 preparation).
 *
 * Hosted verification is NOT RUN (S1: hosted `public` schema empty, several RPCs
 * absent). This test does not claim hosted support; it only makes every table/RPC
 * name the mobile client depends on explicit, so a new name cannot slip into the
 * cutover without review against `docs/shared-backend/` contracts.
 */
const ROOT = path.resolve(__dirname, '../..');
const SCAN_DIRS = ['src/data/supabase', 'src/features'];

/** Supabase-only mobile contract surface (2026-12-02). */
const EXPECTED_RPCS = [
  'api_course_completion',
  'api_final_detail',
  'api_final_intro',
  'api_final_receipt_by_client',
  'api_final_result',
  'api_final_start',
  'api_final_submit',
  'api_practice_start',
  'api_practice_submit',
  'api_project_progress',
  'admin_list_instructors',
  'admin_list_users',
  'admin_user_detail',
  'instructor_course_stats',
  'admin_promote_instructor',
  'admin_revoke_instructor',
  'admin_review_course',
  'admin_update_instructor_profile',
  'admin_assign_course_instructor',
  'admin_remove_course_instructor',
  'admin_set_account_status',
  'instructor_submit_review',
  'api_publish_course',
  'api_quiz_detail',
  'api_quiz_receipt_by_client',
  'api_quiz_start',
  'api_quiz_submit',
  'api_restore_course',
  'api_save_video_position',
  'api_save_quiz_questions',
  'api_set_course_like',
  'api_studio_quiz_detail',
  'api_studio_students',
  'complete_lesson_self',
  'enroll_course_self',
  'record_study_session',
] as const;

/** Tables the Supabase-only client may touch (storage buckets share these names). */
const EXPECTED_TABLES = [
  'announcements',
  'audit_logs',
  'avatars',
  'categories',
  'content_reports',
  'course_bookmarks',
  'course_finals',
  'course_like_counts',
  'course_likes',
  'course_modules',
  'course_progress',
  'course_revisions',
  'audit_events',
  'courses',
  'enrollments',
  'final_answer_options',
  'final_attempts',
  'final_questions',
  'instructor_invitations',
  'learning_notes',
  'learning_path_courses',
  'learning_paths',
  'legal_documents',
  'lesson_assets',
  'lesson_bookmarks',
  'lesson_highlights',
  'lesson_blocks',
  'lesson_progress',
  'lessons',
  'mini_project_progress',
  'mini_projects',
  'notifications',
  'privacy_requests',
  'profiles',
  'questions',
  'quiz_attempts',
  'quizzes',
  'search_history',
  'study_plans',
  'study_sessions',
  'support_requests',
  'user_legal_acceptances',
  'user_privacy_preferences',
  'user_settings',
  'v_course_catalog',
] as const;

function collect(pattern: RegExp): string[] {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry.name)) continue;
      const source = fs.readFileSync(full, 'utf8');
      for (const match of source.matchAll(pattern)) {
        found.add(match[1]!);
      }
    }
  };
  for (const dir of SCAN_DIRS) walk(path.join(ROOT, dir));
  return [...found].sort();
}

describe('Supabase contract usage (S3 preparation)', () => {
  it('uses only the reviewed RPC surface', () => {
    const used = collect(/\.rpc\(\s*['"]([A-Za-z0-9_]+)['"]/g);
    expect(used).toEqual([...EXPECTED_RPCS].sort());
  });

  it('uses only the reviewed table surface', () => {
    const used = [...new Set([
      ...collect(/(?<!Array)\.from(?:<[^>]*>)?\(\s*['"]([A-Za-z0-9_]+)['"]/g),
      // Loose-row/count helpers take the table name as a string argument; keep them visible.
      ...collect(/(?:looseRows|countRows)\(\s*client,\s*['"]([A-Za-z0-9_]+)['"]/g),
    ])].sort();
    expect(used).toEqual([...EXPECTED_TABLES].sort());
  });
});
