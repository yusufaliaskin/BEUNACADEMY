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
  // Reviewed 2026-12-15 (DB1-MIGRATION-0063). Declared by 0063_db1_atomic_contracts_and_cas.sql
  // and independently attested by A04 (#44): SECURITY DEFINER, SET search_path = pg_catalog, public, pg_temp,
  // REVOKE ALL FROM PUBLIC/anon, GRANT EXECUTE TO authenticated, advisory-locked + idempotent + CAS.
  'api_save_learning_note_v2',
  'api_delete_learning_note_v2',
  'api_restore_course_v2',
  'api_create_announcement_v2',
  'api_save_learning_path_v2',
  'api_save_course_final_v2',
  'api_set_course_final_published_v2',
  'api_save_lesson_blocks_v2',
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

interface PreregisteredRpcProvenance {
  readonly migration: string;
  readonly reason: string;
}

/** RPCs approved in the pending migration batch before the client wires them. */
const PREREGISTERED_RPCS: ReadonlyMap<string, PreregisteredRpcProvenance> = new Map([
  [
    'api_submit_support_request',
    {
      migration: '0055_support_request_idempotency.sql',
      reason: 'Approved in the pending migration batch (0055) before client repository wiring.',
    },
  ],
]);

/**
 * RPCs owned exclusively by the shared web baseline (`../BEUN Academy Web/supabase/migrations`).
 * When the sibling web repository is present (or `BEUN_SHARED_MIGRATIONS` is set), every entry
 * below is verified directly against the SQL files on disk; in standalone single-repo CI checkouts
 * this explicit provenance table prevents silent drift while still failing closed on any other RPC.
 */
const WEB_BASELINE_RPC_PROVENANCE: Readonly<Record<string, readonly string[]>> = {
  api_quiz_start: ['202612010001_web_api.sql'],
  // api_restore_course replaced by 0063 api_restore_course_v2 in API2-RPC-1.
  api_studio_students: ['202612010001_web_api.sql'],
  complete_lesson_self: ['202611300001_web_core.sql', '202612010002_web_hardening_and_parity.sql'],
};

const LOCAL_MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const WEB_MIGRATIONS_DIR =
  process.env.BEUN_SHARED_MIGRATIONS || path.resolve(ROOT, '../BEUN Academy Web/supabase/migrations');

function extractDeclaredSqlFunctions(sql: string): string[] {
  const withoutComments = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ');
  const pattern = /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([A-Za-z0-9_]+)"?\s*\(/gi;
  const names = new Set<string>();
  for (const match of withoutComments.matchAll(pattern)) {
    const fnName = match[1]?.toLowerCase();
    if (fnName) names.add(fnName);
  }
  return [...names];
}

function collectDeclaredSqlFunctions(dir: string): Map<string, string[]> {
  const byFunction = new Map<string, Set<string>>();
  if (!fs.existsSync(dir)) return new Map();

  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith('.sql')) continue;
      const rel = path.relative(dir, full).replace(/\\/g, '/');
      const sql = fs.readFileSync(full, 'utf8');
      for (const fnName of extractDeclaredSqlFunctions(sql)) {
        let files = byFunction.get(fnName);
        if (!files) {
          files = new Set<string>();
          byFunction.set(fnName, files);
        }
        files.add(rel);
      }
    }
  };

  walk(dir);
  const result = new Map<string, string[]>();
  for (const [fnName, files] of byFunction.entries()) {
    result.set(fnName, [...files].sort());
  }
  return result;
}

function findUnbackedExpectedRpcs(
  expectedRpcs: readonly string[],
  localDeclarations: ReadonlyMap<string, readonly string[]>,
  webDeclarations: ReadonlyMap<string, readonly string[]> | null,
  webProvenance: Readonly<Record<string, readonly string[]>>,
  preregistered: ReadonlyMap<string, PreregisteredRpcProvenance>,
): string[] {
  const unbacked: string[] = [];
  for (const rpc of expectedRpcs) {
    const prereg = preregistered.get(rpc);
    if (prereg && (!prereg.reason.trim() || !prereg.migration.trim())) {
      unbacked.push(`${rpc} (invalid PREREGISTERED_RPCS provenance)`);
      continue;
    }

    const localFiles = localDeclarations.get(rpc) ?? [];
    if (localFiles.length > 0) {
      if (prereg && !localFiles.includes(prereg.migration)) {
        unbacked.push(`${rpc} (PREREGISTERED_RPCS migration mismatch: expected ${prereg.migration})`);
      }
      continue;
    }

    const expectedWebFiles = webProvenance[rpc];
    if (webDeclarations !== null) {
      const actualWebFiles = webDeclarations.get(rpc) ?? [];
      if (actualWebFiles.length > 0 && expectedWebFiles && expectedWebFiles.length > 0) {
        continue;
      }
      unbacked.push(rpc);
      continue;
    }

    if (expectedWebFiles && expectedWebFiles.length > 0) {
      continue;
    }

    unbacked.push(rpc);
  }
  return unbacked;
}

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
    const usedOrPreregistered = [...new Set([...used, ...PREREGISTERED_RPCS.keys()])].sort();
    expect(usedOrPreregistered).toEqual([...EXPECTED_RPCS].sort());
  });

  it('declares every EXPECTED_RPCS entry in local or web-baseline SQL migrations with verified provenance (V19-77)', () => {
    const localDeclarations = collectDeclaredSqlFunctions(LOCAL_MIGRATIONS_DIR);
    const webDirExists = fs.existsSync(WEB_MIGRATIONS_DIR);
    const webDeclarations = webDirExists ? collectDeclaredSqlFunctions(WEB_MIGRATIONS_DIR) : null;

    const unbacked = findUnbackedExpectedRpcs(
      EXPECTED_RPCS,
      localDeclarations,
      webDeclarations,
      WEB_BASELINE_RPC_PROVENANCE,
      PREREGISTERED_RPCS,
    );
    expect(unbacked).toEqual([]);

    // No web-only provenance exemption may remain if a migration in this repo already declares the RPC,
    // and when the web repo is present every listed web provenance file must genuinely declare the RPC.
    for (const [rpc, expectedFiles] of Object.entries(WEB_BASELINE_RPC_PROVENANCE)) {
      expect(EXPECTED_RPCS).toContain(rpc);
      expect(expectedFiles.length).toBeGreaterThan(0);
      expect(localDeclarations.has(rpc)).toBe(false);
      if (webDeclarations !== null) {
        expect(webDeclarations.get(rpc)).toEqual([...expectedFiles].sort());
      }
    }
  });

  it('fails closed when a declaring migration is removed or SQL comments out a function (V19-77)', () => {
    const localDeclarations = collectDeclaredSqlFunctions(LOCAL_MIGRATIONS_DIR);
    const mutatedLocal = new Map(localDeclarations);
    mutatedLocal.delete('admin_reconcile_instructor_invitation_delivery');

    const unbackedAfterRemoval = findUnbackedExpectedRpcs(
      EXPECTED_RPCS,
      mutatedLocal,
      new Map(Object.entries(WEB_BASELINE_RPC_PROVENANCE).map(([k, v]) => [k, [...v]])),
      WEB_BASELINE_RPC_PROVENANCE,
      PREREGISTERED_RPCS,
    );
    expect(unbackedAfterRemoval).toEqual(['admin_reconcile_instructor_invitation_delivery']);

    const badPreregistered = new Map<string, PreregisteredRpcProvenance>([
      ['api_submit_support_request', { migration: '', reason: '' }],
    ]);
    const unbackedBadProvenance = findUnbackedExpectedRpcs(
      EXPECTED_RPCS,
      localDeclarations,
      new Map(Object.entries(WEB_BASELINE_RPC_PROVENANCE).map(([k, v]) => [k, [...v]])),
      WEB_BASELINE_RPC_PROVENANCE,
      badPreregistered,
    );
    expect(unbackedBadProvenance).toContain('api_submit_support_request (invalid PREREGISTERED_RPCS provenance)');

    const commentedOutSql = [
      '-- CREATE OR REPLACE FUNCTION public.commented_line_rpc(p_id uuid) RETURNS void',
      '/* CREATE FUNCTION public.commented_block_rpc() RETURNS boolean */',
    ].join('\n');
    expect(extractDeclaredSqlFunctions(commentedOutSql)).toEqual([]);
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
