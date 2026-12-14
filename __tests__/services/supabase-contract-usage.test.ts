import fs from 'node:fs';
import path from 'node:path';

/**
 * Contract drift guard for the mobile Supabase client.
 *
 * The allowlist covers both deployed interfaces and locally rehearsed migrations.
 * Hosted availability is tracked separately in docs/BACKEND.md.
 */
const ROOT = path.resolve(__dirname, '../..');
const SCAN_DIRS = ['src/data/supabase', 'src/features', 'src/services'];

/** Supabase-only mobile contract surface (2026-12-02). */
const EXPECTED_RPCS = [
  'accept_instructor_invitation',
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
  'admin_cancel_instructor_invitation',
  // Reviewed 2026-12-14 (V19.1 W2). Declared by supabase/migrations/0061_invite_delivery_reconciliation.sql
  // and independently attested by A04 (16 §2, re-confirmed 18 §3): BEGIN;/COMMIT;-wrapped, GRANT EXECUTE TO
  // authenticated, REVOKE from anon AND public, SET search_path = '', owner-privilege grantor, returns JSONB,
  // no raw-email echo, applied nowhere hosted yet. The client reaches it ONLY from
  // instructorAdminRepository.reconcileInvitationDelivery (the single reconcile path); it does not widen any
  // table surface (reconcile reads no table directly). Added deliberately, not by weakening this guard.
  'admin_reconcile_instructor_invitation_delivery',
  'admin_create_instructor_invitation',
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
  'api_reorder_course_modules',
  'api_reorder_module_lessons',
  'api_get_or_create_course_revision_draft',
  'api_get_course_revision',
  'api_list_course_revision_reviews',
  'api_save_course_revision_draft',
  'api_submit_course_revision_draft',
  'api_review_course_revision',
  'api_publish_course_revision',
  'api_restore_course',
  'api_save_lesson_blocks',
  'api_save_video_position',
  'api_start_lesson',
  'api_save_quiz_questions',
  'api_set_course_like',
  'api_studio_quiz_detail',
  'api_studio_students',
  'api_submit_support_request',
  'complete_lesson_self',
  'enroll_course_self',
  'is_course_instructor',
  'record_study_session',
  'register_push_device',
  'revoke_push_device',
] as const;

/** Tables the Supabase-only client may touch (storage buckets share these names). */
const EXPECTED_TABLES = [
  'announcements',
  'audit_logs',
  'avatars',
  'categories',
  'content_reports',
  'course_assignments',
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
  'notification_reads',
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

/** RPCs approved in the pending migration batch before the client wires them. */
const PREREGISTERED_RPCS = new Set<string>(['api_submit_support_request']);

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
        for (let g = 1; g < match.length; g++) {
          const v = match[g];
          if (v) found.add(v);
        }
      }
    }
  };
  for (const dir of SCAN_DIRS) walk(path.join(ROOT, dir));
  return [...found].sort();
}

describe('Supabase contract usage (S3 preparation)', () => {
  it('uses only the reviewed RPC surface', () => {
    const used = collect(/\.(?:rpc|request)\(\s*['"]((?:api_|admin_|accept_|enroll_|complete_|record_|register_|instructor_|is_|revoke_)[A-Za-z0-9_]+)['"]|(?:^|[^.])rpc\([^)]*\)\(\s*['"]((?:api_|admin_|accept_|enroll_|complete_|record_|register_|instructor_|is_|revoke_)[A-Za-z0-9_]+)['"]/g);
    const usedOrPreregistered = [...new Set([...used, ...PREREGISTERED_RPCS])].sort();
    expect(usedOrPreregistered).toEqual([...EXPECTED_RPCS].sort());
  });

  it('uses only the reviewed table surface', () => {
    const used = [...new Set([
      ...collect(/(?<!Array)\.from(?:<[^>]*>)?\(\s*['"]([A-Za-z0-9_]+)['"]/g),
      // Loose-row/count helpers take the table name as a string argument; keep them visible.
      ...collect(/(?:looseRows|countRows)\(\s*client,\s*['"]([A-Za-z0-9_]+)['"]/g),
      // Curried loose(client)('table') accessor used by notification and bookmark repos.
      ...collect(/(?:^|[^.])loose\([^)]*\)\(\s*['"]([A-Za-z0-9_]+)['"]/g),
    ])].sort();
    expect(used).toEqual([...EXPECTED_TABLES].sort());
  });
});
