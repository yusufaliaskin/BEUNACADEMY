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

/** Snapshot 2026-12-01. Status: UNVERIFIED against hosted (S1 NOT DEPLOYED). */
const EXPECTED_RPCS = [
  'api_course_completion',
  'api_final_detail',
  'api_final_intro',
  'api_final_receipt_by_client',
  'api_final_result',
  'api_final_start',
  'api_final_submit',
  'api_publish_course',
  'api_practice_start',
  'api_practice_submit',
  'api_project_progress',
  'api_quiz_detail',
  'api_quiz_receipt_by_client',
  'api_quiz_start',
  'api_quiz_submit',
  'api_restore_course',
  'api_save_quiz_questions',
  'api_studio_quiz_detail',
  'api_studio_students',
  'complete_lesson_self',
  'complete_lesson_v2',
  'current_streak',
  'enroll_in_course_v2',
  'enroll_course_self',
  'get_course_text_download_manifest',
  'longest_streak',
  'mark_lesson_started_v2',
  'read_verified_receipt',
  'record_study_minutes_v2',
  'save_video_position_v2',
  'set_bookmark_v2',
  'submit_quiz_verified',
] as const;

/** Snapshot 2026-12-01 — includes dormant legacy/gamification/notes tables that stay unreachable in UI (V10 scope). */
const EXPECTED_TABLES = [
  'achievements',
  'announcements',
  'audit_logs',
  'content_reports',
  'course_finals',
  'course_revisions',
  'final_answer_options',
  'final_attempts',
  'final_questions',
  'learning_path_courses',
  'learning_paths',
  'mini_project_progress',
  'mini_projects',
  'quiz_attempts',
  'answer_options_view',
  'avatars',
  'categories',
  'content_downloads',
  'course_bookmarks',
  'course_modules',
  'course_progress',
  'course_stats',
  'courses',
  'enrollments',
  'learning_activity',
  'learning_events',
  'learning_notes',
  'lesson_assets',
  'lesson_blocks',
  'lesson_progress',
  'lessons',
  'mission_progress',
  'missions',
  'notifications',
  'profiles',
  'questions',
  'quizzes',
  'saved_items',
  'streak_days',
  'user_achievements',
  'user_devices',
  'user_levels',
  'user_preferences',
  'user_settings',
  'v_course_catalog',
  'xp_transactions',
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
