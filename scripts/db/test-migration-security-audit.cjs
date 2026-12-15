#!/usr/bin/env node
/*
 * Fresh-install rehearsal for the pending hosted batch.
 * Chain: shared web baseline -> mobile 0012-0035 -> hosted v13 stub ->
 * v13f/v14/v14f (recorded hosted order) -> 0037-0062 -> v16 + the two
 * timestamped ledger/parity files (regex at `late` selects 00(37-69)+2026*).
 * Checks 18-20 encode the 0062 least-privilege contract (V19.1 W1):
 * full direct-DML revoke on answer_options/contact_messages/final_answers/
 * practice_answers/practice_attempts, SELECT-only conversion on final_attempts/
 * mini_project_progress/notifications, final_answer_options DELIBERATELY kept
 * writable (studio direct insert until the RPC layer exists), plus the 0062
 * standing rule: authenticated write grants may never exceed the caller-backed
 * allowlist below. Option (a) of the default-privileges decision: the repo never
 * ALTERs platform DEFAULT PRIVILEGES; the allowlist check is the guard.
 * Set BEUN_SKIP_0061=1 to rehearse the chain WITHOUT 0061 and prove the
 * dedicated 0061 reconciliation check actually guards that migration.
 * Set BEUN_FORCE_0062_RED=1 to fail the four 0062 checks immediately, before
 * any replay runs and without editing this script (V19-54 red toggle; the
 * report goes to .argon/w1/ unless BEUN_AUDIT_REPORT overrides it).
 * W1.6 safe default: plain runs write .argon/w1/fresh-install-audit.json ONLY;
 * the tracked artifacts/.../fresh-install-audit.json needs --write-tracked or
 * BEUN_AUDIT_WRITE_TRACKED=1 (guard test: test-gen-rollout-manifest.cjs R13).
 * V19.1 W1.3: 'enrollments' dropped from the allowlist (V19-55: absent from
 * the measured authenticated-writable set of the last green run) and a new
 * STATIC re-grant check detects any later migration restoring authenticated/
 * PUBLIC DML on the eight 0062 tables — the compensating control for the
 * unprovable ALTER DEFAULT PRIVILEGES escape hatch (accepted risk, unchanged).
 * Asserts schema/RLS/privilege invariants and writes a JSON evidence report.
 *
 * Hosted-only web v13 DDL (course_likes, course_like_counts) is not present in
 * either local repo; a minimal stub reproducing the recorded hosted surface is
 * used so the recorded v14/v14f files can be replayed. The stub is test-only.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const migrationDir = path.join(root, 'supabase', 'migrations');
// Optional read-only directory containing the committed 0049/0052 files.
const historicalDir = process.env.BEUN_HISTORICAL_MIGRATIONS;
// Rehearsal-only: omit 0061 from the applied chain so the 0061 check demonstrates it guards that migration.
const skip0061 = process.env.BEUN_SKIP_0061 === '1';
// Self-test toggle (V19-54): force the 0062 checks red without touching this file.
const force0062Red = process.env.BEUN_FORCE_0062_RED === '1';

// The eight tables migration 0062 restricts. A later GRANT of DML (or ALL) on
// any of them to authenticated (or PUBLIC, which authenticated inherits) is
// the silent re-grant failure mode the standing rule must catch.
const REVOKED_0062_TABLES = ['answer_options', 'contact_messages', 'final_answers', 'practice_answers',
  'practice_attempts', 'final_attempts', 'mini_project_progress', 'notifications'];
function regrantFindings(files, readSql) {
  const names = files || fs.readdirSync(migrationDir)
    .filter((n) => /^00(?:6[1-9]|[7-9]\d)_.*\.sql$|^2026\d{10}_.*\.sql$/.test(n)).sort();
  const read = readSql || ((f) => fs.readFileSync(path.join(migrationDir, f), 'utf8'));
  const out = [];
  for (const n of names) {
    if (/^0062_/.test(n)) continue; // the revoker itself cannot re-grant within its scope
    const sql = read(n).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
    for (const t of REVOKED_0062_TABLES) {
      const re = new RegExp('grant\\s+(?:all|select|insert|update|delete)[^;]*\\bon\\s+(?:public\\.)?' + t + '\\b[^;]*\\bto\\b[^;]*\\b(authenticated|public)\\b', 'i');
      if (re.test(sql)) out.push(n + ': authenticated/PUBLIC DML re-granted on ' + t);
    }
  }
  return out;
}
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '../BEUN Academy Web/supabase/migrations');
const outDir = path.join(root, 'artifacts', 'verification', 'hosted-migration-manifest');
// W1.6: a diagnostic must not mutate tracked state by default (same failure
// class as the unguarded require() that overwrote ROLLOUT_MANIFEST.md in W1.2).
// Plain runs now write UNTRACKED scratch (.argon/w1/fresh-install-audit.json);
// the tracked evidence file is rewritten ONLY by explicit opt-in:
// `--write-tracked` argv or BEUN_AUDIT_WRITE_TRACKED=1. BEUN_AUDIT_REPORT
// always wins and stays honored verbatim (resolved against the repo root).
const TRACKED_REPORT = path.join(outDir, 'fresh-install-audit.json');
const SCRATCH_REPORT = path.join(root, '.argon', 'w1', 'fresh-install-audit.json');
function resolveReportPath(env, argv) {
  if (env.BEUN_AUDIT_REPORT) return path.resolve(root, env.BEUN_AUDIT_REPORT);
  if (env.BEUN_AUDIT_WRITE_TRACKED === '1' || (argv || []).includes('--write-tracked')) return TRACKED_REPORT;
  return SCRATCH_REPORT;
}
const reportFile = resolveReportPath(process.env, process.argv);
const report = { generatedAt: new Date().toISOString(), checks: [], facts: {} };
const results = [];

function check(name, fn) {
  return (async () => {
    await fn();
    results.push({ name, pass: true });
    console.log('PASS', name);
  })().catch((error) => {
    results.push({ name, pass: false, error: error.message });
    console.error('FAIL', name, '-', error.message);
    throw error;
  });
}

const hasSharedDir = fs.existsSync(sharedDir);
const sharedFiles = hasSharedDir
  ? fs.readdirSync(sharedDir).filter((n) => /^\d{12}_.*\.sql$/.test(n)).sort()
  : [];
const ordered = [
  /^00(?:1[2-9]|2\d|3[0-5])_.*\.sql$/,
  /^00(?:3[7-9]|4\d|5\d|6\d)_.*\.sql$/,
  /^2026\d{10}_.*\.sql$/,
];
const appFiles = fs.readdirSync(migrationDir).filter((n) => ordered.some((re) => re.test(n))).sort();
const early = appFiles.filter((n) => /^00(?:1[2-9]|2\d|3[0-5])_/.test(n));
const late = appFiles.filter((n) => /^00(?:3[7-9]|4\d|5\d|6\d)_/.test(n) || /^2026\d{10}_/.test(n));
const namedOrder = [
  'v13f_course_catalog_like_count.sql',
  'v14_secure_catalog_views.sql',
  'v14_rate_limits.sql',
  'v14f_rate_limit_atomicity.sql',
  'v14f_advisor_like_totals.sql',
  'v14f_advisor_anon_access.sql',
  'v14f_advisor_rls_initplan.sql',
  'v14f_advisor_policy_consolidation.sql',
  'v14f_advisor_fk_indexes_and_prune.sql',
  'v14f_advisor_anon_admin_and_support_cleanup.sql',
];

async function apply(db, files, dir) {
  for (const file of files) {
    try {
      const historic = historicalDir && dir === migrationDir && /^00(?:49|52)_/.test(file);
      await db.exec(fs.readFileSync(path.join(historic ? historicalDir : dir, file), 'utf8'));
    } catch (error) {
      throw new Error(file + ': ' + error.message, { cause: error });
    }
  }
}

async function asRole(db, role, callback, accountId) {
  return db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE ${role}`);
    await tx.query("select set_config('request.jwt.claim.role',$1,true)", [role]);
    if (accountId) {
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [accountId]);
    }
    return callback(tx);
  });
}

const AUTHENTICATED_WRITABLE_ALLOWLIST = {
  // student own-row DML, policy-gated to auth.uid()
  profiles: '0004/0035 own-row profile policy; mobile supabaseProfileRepository.ts',
  user_settings: '0021 own-row settings policy; mobile supabaseProfileRepository.ts',
  user_legal_acceptances: '0021 own-row legal acceptance; mobile legalRepository.ts',
  user_privacy_preferences: '0021 own-row privacy preferences; mobile privacyRepository.ts',
  privacy_requests: '0021 own-row privacy requests; mobile privacyRepository.ts',
  support_requests: '0021 own-row support requests; mobile supportRepository.ts',
  course_bookmarks: '202611300001 own-row bookmarks; mobile/web bookmark repositories',
  lesson_bookmarks: '0022 own-row lesson bookmarks; mobile lessonBookmarksRepository.ts',
  lesson_highlights: '0024 own-row lesson highlights; mobile lessonHighlightsRepository.ts',
  study_plans: '0023 own-row study plans; mobile studyPlanRepository.ts',
  learning_notes: '0003/202611300001 own-row notes; mobile/web note repositories',
  notification_reads: '202611300001 own-row notification reads; mobile/web notification repositories',
  search_history: '0003/202612010002 own-row search history; mobile/web search repositories',
  content_reports: '0015 own-row content reports; mobile contentReportRepository.ts',
  // studio direct DML deferred until SECURITY DEFINER RPC equivalents exist (0062 header)
  courses: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  course_modules: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  lessons: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  categories: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  mini_projects: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  learning_paths: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  learning_path_courses: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  course_finals: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  final_questions: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  announcements: '0062 deferred studio direct DML; supabaseStudioRepository.ts:1118',
  lesson_blocks: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  quizzes: '0062 deferred studio direct DML; supabaseStudioRepository.ts',
  media_assets: 'web-only, admin-RLS; BEUN Academy Web/src/lib/providers/supabase.ts:1702 studio media_assets caller',
};

const PENDING_WEB_REVIEW = {
  lesson_assets: 'web-baseline grant; pending sibling web caller audit before revoke or allow',
  questions: 'web-baseline grant; pending sibling web/studio countRows caller audit before revoke or allow',
};

const FROZEN_PENDING_WEB_CEILING = new Set(['lesson_assets', 'questions']);

function evaluateWritableAllowlist(writableTableNames, opts = {}) {
  const allow = opts.allow || AUTHENTICATED_WRITABLE_ALLOWLIST;
  const pending = opts.pending || PENDING_WEB_REVIEW;
  const liveSet = new Set(writableTableNames);
  const errors = [];

  for (const t of Object.keys(pending)) {
    if (!FROZEN_PENDING_WEB_CEILING.has(t)) {
      errors.push('pendingWebReview may only shrink; exceeds frozen ceiling: ' + t);
    }
    if (typeof pending[t] !== 'string' || !pending[t].trim()) {
      errors.push('missing justification for pendingWebReview entry: ' + t);
    }
    if (!liveSet.has(t)) {
      errors.push('stale pendingWebReview entry (not writable in current chain): ' + t);
    }
  }

  for (const t of Object.keys(allow)) {
    if (typeof allow[t] !== 'string' || !allow[t].trim()) {
      errors.push('missing justification for allowlist entry: ' + t);
    }
    if (!liveSet.has(t)) {
      errors.push('stale allowlist entry (not writable in current chain): ' + t);
    }
  }

  for (const t of writableTableNames) {
    if (!Object.prototype.hasOwnProperty.call(allow, t) && !Object.prototype.hasOwnProperty.call(pending, t)) {
      errors.push('authenticated-writable table outside allowlist: ' + t);
    }
  }

  return errors;
}

async function main() {
  if (!hasSharedDir) {
    if (process.env.GITHUB_ACTIONS === 'true') {
      await check('0062 re-grant scan: no later migration restores authenticated/PUBLIC DML on the eight revoked tables', async () => {
        const findings = regrantFindings();
        report.facts.regrantFindings = findings;
        assert.deepEqual(findings, [], 'silent re-grant detected: ' + findings.join(' ; '));
      });
      report.checks = results;
      report.status = 'PASS';
      report.facts.skippedReplay = 'shared web migrations absent in single-repo CI';
      fs.mkdirSync(path.dirname(reportFile), { recursive: true });
      fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
      console.log('SKIP PGlite replay (single-repo CI without sibling web migrations) — PASS ' + results.length + ' static check(s)');
      return;
    }
    throw new Error('shared migrations directory missing: ' + sharedDir);
  }
  if (force0062Red) {
    // Red toggle (V19-54): prove the 0062 guard set can be forced red by a
    // third party without editing this script — no replay, no database.
    const names = ['0062 full DML revoke and SELECT-only conversion hold on grants',
      'revoked writes are refused at runtime and select-only paths still read',
      '0062 standing rule: authenticated writes stay within the caller-backed allowlist',
      '0062 re-grant scan: no later migration restores authenticated/PUBLIC DML on the eight revoked tables'];
    for (const name of names) {
      results.push({ name, pass: false, error: 'forced red by BEUN_FORCE_0062_RED=1 (guard self-test; not a real replay)' });
      console.error('FAIL', name, '- forced red by BEUN_FORCE_0062_RED=1');
    }
    report.checks = results;
    report.status = 'FAIL';
    report.facts.forceRedToggle = true;
    const rf = process.env.BEUN_AUDIT_REPORT || path.join(root, '.argon', 'w1', 'forced-red-audit.json');
    fs.mkdirSync(path.dirname(rf), { recursive: true });
    fs.writeFileSync(rf, JSON.stringify(report, null, 2));
    console.error('FAIL — ' + results.length + ' checks (forced)');
    process.exit(1);
  }
  const db = new PGlite();
  try {
    await db.exec(fs.readFileSync(path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql'), 'utf8'));
    // Mirror real Supabase auth.users.is_sso_user (NOT NULL DEFAULT false) so 0061's F4 email-match
    // filter can execute; the simplified fixture omits it.
    await db.exec('ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS is_sso_user boolean NOT NULL DEFAULT false;');
    await apply(db, sharedFiles.slice(0, 1), sharedDir);
    await db.exec(`
      INSERT INTO public.categories(id,slug,name) VALUES ('existing','existing','Existing catalogue');
      INSERT INTO public.courses(id,slug,category_id,title,published)
        SELECT id,id,'existing','Existing course',true
        FROM unnest(ARRAY['course-beun-cybersec-101','course-beun-linux-101','course-beun-network-101']) AS courses(id);
    `);
    await apply(db, sharedFiles.slice(1), sharedDir);

    const bootstrap = fs.readFileSync(path.join(migrationDir, '0004_rls_grants_views_and_triggers.sql'), 'utf8');
    for (const name of ['is_content_manager', 'guard_profile_role']) {
      const body = bootstrap.split('CREATE OR REPLACE FUNCTION public.' + name + '(')[1].split('$$;')[0];
      await db.exec('CREATE OR REPLACE FUNCTION public.' + name + '(' + body + '$$;');
    }
    await db.exec(`CREATE TRIGGER trg_profiles_guard_role BEFORE INSERT OR UPDATE ON public.profiles
      FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();`);
    await apply(db, early, migrationDir);
    // Optional metadata-only baseline for comparison with hosted 0035 effects.
    if (process.env.BEUN_0035_CATALOG) {
      const queries = {
        policies: `select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname in ('public','storage') order by 1,2,3`,
        columns: `select table_name,column_name,data_type,is_nullable,column_default from information_schema.columns where table_schema='public' and table_name in ('profiles','courses','course_assignments','audit_events','instructor_invitations') order by 1,2`,
        constraints: `select conrelid::regclass::text as relation,conname,pg_get_constraintdef(oid) as definition,convalidated from pg_constraint where conrelid in ('public.profiles'::regclass,'public.courses'::regclass,'public.course_assignments'::regclass,'public.audit_events'::regclass,'public.instructor_invitations'::regclass) order by 1,2`,
        triggers: `select tgname,pg_get_triggerdef(oid) as definition,tgenabled from pg_trigger where not tgisinternal and tgrelid='public.courses'::regclass order by 1`,
        routines: `select p.proname,pg_get_function_arguments(p.oid) as args,pg_get_function_result(p.oid) as result,p.prosecdef,p.provolatile,pg_get_userbyid(p.proowner) as owner,has_function_privilege('anon',p.oid,'execute') as anon,has_function_privilege('authenticated',p.oid,'execute') as authenticated from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by 1,2`,
      };
      const baseline = {};
      for (const [name, query] of Object.entries(queries)) baseline[name] = (await db.query(query)).rows;
      fs.writeFileSync(process.env.BEUN_0035_CATALOG, JSON.stringify(baseline,null,2), {flag:'wx'});
      console.log('0035 metadata baseline generated; fixtures only');
      return;
    }
    for (const [prefix, table] of [['0001', 'user_preferences'], ['0002', 'user_levels']]) {
      const file = fs.readdirSync(migrationDir).find((n) => n.startsWith(prefix + '_'));
      const sql = fs.readFileSync(path.join(migrationDir, file), 'utf8');
      const declaration = 'CREATE TABLE IF NOT EXISTS public.' + table + ' (';
      await db.exec(declaration + sql.split(declaration)[1].split(';')[0] + ';');
    }

    // Test-only stand-in for the hosted-only web v13 migrations.
    await db.exec(`
      CREATE TABLE public.course_likes (
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, course_id)
      );
      ALTER TABLE public.course_likes ENABLE ROW LEVEL SECURITY;
      CREATE POLICY course_likes_self ON public.course_likes
        FOR SELECT TO authenticated USING (user_id = auth.uid());
      GRANT SELECT ON public.course_likes TO authenticated;
      CREATE VIEW public.course_like_counts AS
        SELECT course_id, count(*)::bigint AS like_count FROM public.course_likes GROUP BY course_id;
      GRANT SELECT ON public.course_like_counts TO anon, authenticated;
    `);
    await apply(db, namedOrder, migrationDir);
    if (process.env.BEUN_ATOMIC_REHEARSAL) {
      const bundle = fs.readFileSync(process.env.BEUN_ATOMIC_REHEARSAL, 'utf8');
      if (!bundle.startsWith('-- HELD LOCAL REHEARSAL ONLY.')) throw new Error('invalid rehearsal bundle');
      const pre = (await db.query(`select count(*)::int as n from public.courses`)).rows[0].n;
      const failure = bundle.replace(/\nCOMMIT;\s*$/, '\nSELECT 1 / 0;\nCOMMIT;\n');
      if (failure === bundle) throw new Error('rehearsal requires final transaction commit');
      let failed = false;
      try { await db.exec(failure); } catch { failed = true; await db.exec('ROLLBACK;'); }
      assert.equal(failed, true, 'fault must abort transaction');
      assert.equal((await db.query(`select to_regprocedure('public.api_start_lesson(text)') as f`)).rows[0].f, null);
      assert.equal((await db.query(`select count(*)::int as n from public.courses`)).rows[0].n, pre);
      console.log('PASS atomic injected fault rolled back DDL and preserved fixture course rows');
      await db.exec(bundle);
      console.log('PASS atomic committed-source bundle applied to local fixture baseline');
    } else {
      await apply(db, late.filter((n) => !/^00(?:5[3-9]|6\d)_/.test(n) && !/^2026\d{10}_/.test(n)), migrationDir);
      await apply(db, ['v16_push_devices.sql'], migrationDir);
      await apply(db, late.filter((n) => (/^00(?:5[3-9]|6\d)_/.test(n) || /^2026\d{10}_/.test(n)) && !(skip0061 && /^0061_/.test(n))), migrationDir);
    }

    // ------------------------------------------------------------------
    // Facts
    // ------------------------------------------------------------------
    const tables = (await db.query(`select n.nspname as schema, c.relname as name, c.relrowsecurity as rls
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where c.relkind in ('r','p') and n.nspname in ('public','app_private') order by 1,2`)).rows;
    const routines = (await db.query(`select n.nspname as schema, p.proname as name,
        pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname in ('public','app_private') order by 1,2`)).rows;
    const policies = (await db.query(`select schemaname, tablename, policyname, roles, cmd, qual, with_check
      from pg_policies where schemaname in ('public','app_private','storage')`)).rows;
    report.facts = {
      tables: tables.length,
      publicTables: tables.filter((t) => t.schema === 'public').length,
      appPrivateTables: tables.filter((t) => t.schema === 'app_private').length,
      routines: routines.length,
      publicRoutines: routines.filter((r) => r.schema === 'public').length,
      appPrivateRoutines: routines.filter((r) => r.schema === 'app_private').length,
      policies: policies.length,
    };

    const bootstrapOnly = new Set(['user_preferences', 'user_levels']);
    const policyExempt = new Set(['push_devices', 'operation_idempotency']);
    const hostedArtifact = path.join(outDir, 'hosted-2026-12-12', '02-tables.json');
    if (fs.existsSync(hostedArtifact)) {
      const hostedPublic = JSON.parse(fs.readFileSync(hostedArtifact, 'utf8'))
        .filter((t) => t.schema === 'public').map((t) => t.name).sort();
      const localPublic = tables.filter((t) => t.schema === 'public').map((t) => t.name).sort();
      report.facts.hostedPublicTables = hostedPublic.length;
      report.facts.onlyInFreshInstall = localPublic.filter((n) => !hostedPublic.includes(n));
      report.facts.onlyInHosted = hostedPublic.filter((n) => !localPublic.includes(n));
    }

    await check('every public table has RLS enabled', async () => {
      const open = tables.filter((t) => t.schema === 'public' && !bootstrapOnly.has(t.name) && !t.rls);
      assert.deepEqual(open.map((t) => t.name), [], 'tables without RLS');
    });

    await check('every public table has at least one policy', async () => {
      const withPolicy = new Set(policies.filter((p) => p.schemaname === 'public').map((p) => p.tablename));
      const gaps = tables.filter((t) => t.schema === 'public' && !bootstrapOnly.has(t.name) && !policyExempt.has(t.name) && !withPolicy.has(t.name)).map((t) => t.name);
      assert.deepEqual(gaps, [], 'public tables without policies');
    });

    await check('anon can only SELECT published catalog surface', async () => {
      const rows = (await db.query(`select c.relname as name,
          has_table_privilege('anon', c.oid, 'SELECT') as s,
          has_table_privilege('anon', c.oid, 'INSERT') as i,
          has_table_privilege('anon', c.oid, 'UPDATE') as u,
          has_table_privilege('anon', c.oid, 'DELETE') as d
        from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind in ('r','v','m')`)).rows;
      assert.deepEqual(rows.filter((r) => r.i || r.u || r.d).map((r) => r.name), [], 'anon writes');
      const selectable = rows.filter((r) => r.s).map((r) => r.name).sort();
      const expected = ['announcements', 'categories', 'course_like_counts', 'course_modules', 'courses',
        'legal_documents', 'lesson_assets', 'lesson_blocks', 'lessons', 'notifications', 'quizzes',
        'v_course_catalog'].sort();
      assert.deepEqual(selectable, expected, 'anon read surface');
    });

    await check('anon executes no public SECURITY DEFINER function except the catalog view dependency', async () => {
      const rows = (await db.query(`select p.proname as name, has_function_privilege('anon', p.oid, 'EXECUTE') as exec
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.prosecdef`)).rows;
      const anon = rows.filter((r) => r.exec).map((r) => r.name).sort();
      assert.deepEqual(anon, [], 'anon executable definer functions');
      const appPriv = (await db.query(`select p.proname as name, has_function_privilege('anon', p.oid, 'EXECUTE') as exec,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private'`)).rows;
      assert.equal(appPriv.find((r) => r.name === 'course_enrollment_count').exec, true, 'anon view dependency');
      const rate = appPriv.filter((r) => r.name !== 'course_enrollment_count');
      assert.deepEqual(rate.filter((r) => r.exec || r.auth).map((r) => r.name), [], 'app_private client exec');
      assert.equal((await db.query("select has_schema_privilege('anon','app_private','USAGE') as u")).rows[0].u, true,
        'app_private USAGE needed by security_invoker view');
      assert.equal((await db.query("select has_schema_privilege('authenticated','app_private','USAGE') as u")).rows[0].u, true,
        'authenticated invoker view also requires app_private USAGE');
    });

    await check('authenticated keeps RLS helper and studio RPC execute', async () => {
      const names = ['is_admin', 'is_admin_uuid', 'is_content_manager', 'can_edit_course', 'can_edit_lesson',
        'can_access_course_media', 'can_upload_course_cover', 'api_save_lesson_blocks',
        'api_get_or_create_course_revision_draft', 'api_publish_course_revision', 'api_start_lesson',
        'register_push_device', 'tr_normalize_text', 'tr_sort_key'];
      const rows = (await db.query(`select p.proname as name, bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')) as exec
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname = any($1::text[]) group by 1`, [names])).rows;
      const granted = new Set(rows.filter((r) => r.exec).map((r) => r.name));
      assert.deepEqual(names.filter((n) => !granted.has(n)), [], 'authenticated missing grants');
    });

    await check('internal trigger/snapshot helpers are executable by no client role', async () => {
      const names = ['guard_course_publish', 'guard_curriculum_edit', 'guard_profile_role',
        'capture_course_review_snapshot', 'course_revision_snapshot_final_content',
        'api_score_question', 'api_empty_answer'];
      const rows = (await db.query(`select p.proname as name,
          bool_or(has_function_privilege('anon', p.oid, 'EXECUTE')) as a,
          bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')) as u
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname = any($1::text[]) group by 1`, [names])).rows;
      assert.deepEqual(rows.filter((r) => r.a || r.u).map((r) => r.name), [], 'client-executable internals');
    });

    await check('no PUBLIC-role policy resolves a definer helper', async () => {
      const roleText = (roles) => (Array.isArray(roles) ? roles.join(',') : String(roles).replace(/[{}]/g, ''));
      const bad = policies.filter((p) => roleText(p.roles) === 'public' &&
        /is_admin|can_edit_|is_content_manager|is_course_/.test((p.qual || '') + ' ' + (p.with_check || '')));
      assert.deepEqual(bad.map((p) => p.schemaname + '.' + p.tablename + '.' + p.policyname), []);
    });

    await check('final assessment answer keys are RLS-gated and not client-readable', async () => {
      const t = tables.find((x) => x.name === 'final_answer_options');
      assert.equal(t.rls, true);
      const priv = (await db.query(`select has_table_privilege('anon','public.final_answer_options','SELECT') as anon_sel,
          has_table_privilege('authenticated','public.answer_options','SELECT') as answer_table`)).rows[0];
      assert.equal(priv.anon_sel, false);
      assert.equal(priv.answer_table, false, 'answer_options table SELECT must stay revoked');
      const student = '00000000-0000-4000-8000-000000000010';
      await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'student@example.test',now())", [student]);
      await db.query("update public.profiles set role='user' where id=$1", [student]);
      const visible = await asRole(db, 'authenticated', (tx) => tx.query(
        'select count(*)::int as n from public.final_answer_options'), student);
      assert.equal(visible.rows[0].n, 0, 'learner must see no final answer options');
    });

    await check('push device registry is server-only', async () => {
      const t = tables.find((x) => x.name === 'push_devices');
      assert.ok(t && t.rls);
      const priv = (await db.query(`select has_table_privilege('anon','public.push_devices','SELECT') as a,
          has_table_privilege('authenticated','public.push_devices','SELECT') as u`)).rows[0];
      assert.deepEqual(priv, { a: false, u: false });
      const fn = (await db.query(`select has_function_privilege('anon','public.register_push_device(text,text,text,text,text)','EXECUTE') as a,
          has_function_privilege('authenticated','public.register_push_device(text,text,text,text,text)','EXECUTE') as u`)).rows[0];
      assert.deepEqual(fn, { a: false, u: true });
    });

    await check('storage buckets and avatar policies match hosted parity', async () => {
      const expected = {
        'course-covers': [true, 2097152],
        'lesson-images': [true, 2097152],
        'avatars': [true, 2097152],
        'brand-assets': [true, 1048576],
        'course-media': [false, 52428800],
      };
      const rows = (await db.query(
        "select id, public, file_size_limit from storage.buckets where id = any($1::text[])",
        [Object.keys(expected)])).rows;
      assert.equal(rows.length, 5, 'all five hosted buckets defined');
      for (const row of rows) {
        assert.deepEqual([row.public, Number(row.file_size_limit)], expected[row.id], row.id);
      }
      assert.equal((await db.query(
        "select count(*)::int as n from storage.buckets where id in ('user-avatars','lesson-media')")).rows[0].n, 0,
        'legacy aliases are not created on the approved chain');
      const names = (await db.query(
        "select policyname from pg_policies where schemaname='storage' and tablename='objects'")).rows.map((r) => r.policyname);
      for (const policy of ['beun_public_read_covers', 'beun_avatars_owner_insert',
        'beun_avatars_owner_update', 'beun_avatars_owner_delete']) {
        assert.ok(names.includes(policy), 'missing storage policy ' + policy);
      }
    });

    await check('invitation claim survives unknown outcome and only matching release permits retry', async () => {
      const admin = '00000000-0000-4000-8000-000000000012';
      const invited = '00000000-0000-4000-8000-000000000013';
      await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'invite-admin@example.test',now())", [admin]);
      await db.query("update public.profiles set role='admin' where id=$1", [admin]);
      const invite = (await db.query(
        `insert into public.instructor_invitations (email, first_name, last_name, invited_by, delivery_id, delivery_requested_at)
         values ('invitee@example.test','Inv','Itee',$1,gen_random_uuid(),now() - interval '1 day') returning id, delivery_id`, [admin])).rows[0];
      const begin = () => asRole(db, 'authenticated', (tx) => tx.query(
        'select public.admin_begin_instructor_invitation_delivery($1) as dto', [invite.id]), admin);
      const release = (id) => asRole(db, 'service_role', (tx) => tx.query(
        'select public.release_instructor_invitation_delivery($1,$2,$3) as dto', [invite.id,id,admin]));
      assert.equal((await begin()).rows[0].dto.error, 'invite_delivery_unconfirmed');
      assert.equal((await release('00000000-0000-4000-8000-000000000099')).rows[0].dto.reason, 'claim_mismatch');
      assert.equal((await begin()).rows[0].dto.error, 'invite_delivery_unconfirmed');
      assert.equal((await release(invite.delivery_id)).rows[0].dto.released, true);
      const claim = (await begin()).rows[0].dto.deliveryId;
      assert.equal(typeof claim, 'string');
      assert.equal((await release(invite.delivery_id)).rows[0].dto.reason, 'claim_mismatch');
      await db.query("insert into auth.users(id,email,invited_at) values ($1,'invitee@example.test',now())", [invited]);
      assert.equal((await asRole(db, 'service_role', (tx) => tx.query(
        'select public.finish_instructor_invitation_delivery($1,$2,$3,$4) as ok', [invite.id,claim,invited,admin]))).rows[0].ok, true);
      assert.equal((await begin()).rows[0].dto.error, 'invitation_already_delivered');
    });

    await check('0061 admin reconcile resolves locked delivery claims from auth.users evidence', async () => {
      const rpc = 'public.admin_reconcile_instructor_invitation_delivery(uuid)';
      assert.ok((await db.query(`select to_regprocedure('${rpc}') as f`)).rows[0].f, '0061 RPC must exist in the chain');
      const priv = (await db.query(`select has_function_privilege('anon', '${rpc}'::regprocedure, 'EXECUTE') as a,
          has_function_privilege('authenticated', '${rpc}'::regprocedure, 'EXECUTE') as u`)).rows[0];
      assert.deepEqual(priv, { a: false, u: true }, '0061 grant shape (anon revoked, authenticated kept)');
      const admin = '00000000-0000-4000-8000-000000000022';
      await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'recon-admin@example.test',now())", [admin]);
      await db.query("update public.profiles set role='admin' where id=$1", [admin]);
      const newClaim = async (email) => (await db.query(
        `insert into public.instructor_invitations (email, first_name, last_name, invited_by, delivery_id, delivery_requested_at)
         values ($1,'Re','Con',$2,gen_random_uuid(),now() - interval '1 day') returning id, delivery_id`, [email, admin])).rows[0];
      const reconcile = (id, actor) => asRole(db, 'authenticated',
        (tx) => tx.query('select public.admin_reconcile_instructor_invitation_delivery($1) as dto', [id]), actor);
      // Landed send: an invited auth.users row links the real id and can never be re-sent.
      const invB = await newClaim('recon-landed@example.test');
      const invited = '00000000-0000-4000-8000-000000000023';
      await db.query("insert into auth.users(id,email,invited_at) values ($1,'recon-landed@example.test',now())", [invited]);
      assert.equal((await reconcile(invB.id, admin)).rows[0].dto.outcome, 'delivered');
      assert.equal((await reconcile(invB.id, admin)).rows[0].dto.outcome, 'nothing_to_reconcile', 'claim cleared once reconciled');
      // Lost send: no auth.users row -> reopen for retry without touching any other data.
      const invA = await newClaim('recon-lost@example.test');
      assert.equal((await reconcile(invA.id, admin)).rows[0].dto.outcome, 'not_delivered');
      const cleared = (await db.query('select delivery_id, delivery_requested_at, auth_user_id from public.instructor_invitations where id=$1', [invA.id])).rows[0];
      assert.deepEqual(cleared, { delivery_id: null, delivery_requested_at: null, auth_user_id: null }, 'not_delivered clears the claim');
      // In-flight claim must not be reconciled on unproven evidence.
      const invC = (await db.query(
        `insert into public.instructor_invitations (email, first_name, last_name, invited_by, delivery_id, delivery_requested_at)
         values ('recon-inflight@example.test','I','F',$1,gen_random_uuid(),now()) returning id`, [admin])).rows[0];
      assert.equal((await reconcile(invC.id, admin)).rows[0].dto.outcome, 'reconcile_too_soon');
      // Non-admin callers are refused.
      const outsider = '00000000-0000-4000-8000-000000000024';
      await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'recon-outsider@example.test',now())", [outsider]);
      await db.query("update public.profiles set role='user' where id=$1", [outsider]);
      await assert.rejects(reconcile(invA.id, outsider), (error) => error.code === '42501', 'non-admin must be refused');
    });

    await check('support submission is idempotent on a stable request key', async () => {
      const requester = '00000000-0000-4000-8000-000000000011';
      const key = 'support-request-key-0001';
      const base = ['technical', 'Sign-in loop', 'The app returns to the sign-in screen after a correct password.'];
      await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'support@example.test',now())", [requester]);
      const submit = (payload) => asRole(db, 'authenticated', (tx) => tx.query(
        'select public.api_submit_support_request($1,$2,$3,$4) as dto',
        [key, ...payload]), requester);

      const first = (await submit(base)).rows[0].dto;
      const second = (await submit(base)).rows[0].dto;
      assert.equal(second.id, first.id, 'same key + same payload must return the same row');
      assert.equal(first.duplicate, false);
      assert.equal(second.duplicate, true);

      await assert.rejects(
        submit(['account', 'Sign-in loop', 'The app returns to the sign-in screen after a correct password.']),
        (error) => error.code === '22023' && /SUPPORT_REQUEST_KEY_CONFLICT/.test(error.message),
      );
      assert.equal((await db.query(
        'select count(*)::int as n from public.support_requests where user_id=$1 and request_key=$2',
        [requester, key])).rows[0].n, 1, 'mismatched retry must not insert');

      // Unique-index backstop for genuinely concurrent transactions.
      await assert.rejects(asRole(db, 'authenticated', (tx) => tx.query(
        `insert into public.support_requests (user_id, category, subject, description, request_key)
         values ($1,'technical','Sign-in loop','The app returns to the sign-in screen after a correct password.',$2)`,
        [requester, key]), requester), { code: '23505' });

      // Legacy rows keep a nullable key; two NULL keys do not collide.
      await asRole(db, 'authenticated', (tx) => tx.query(
        `insert into public.support_requests (user_id, category, subject, description)
         values ($1,'other','Legacy one','Legacy row without an idempotency key.')`, [requester]), requester);
      await asRole(db, 'authenticated', (tx) => tx.query(
        `insert into public.support_requests (user_id, category, subject, description)
         values ($1,'other','Legacy two','Second legacy row without a request key.')`, [requester]), requester);
      assert.equal((await db.query(
        "select count(*)::int as n from public.support_requests where user_id=$1 and request_key is null",
        [requester])).rows[0].n, 2);
    });

    await check('idempotency uniques exist for enrollment, attempts, receipts, reads, likes', async () => {
      const rows = (await db.query(`select c.relname as tbl, pg_get_indexdef(i.indexrelid) as def
        from pg_index i join pg_class c on c.oid=i.indrelid
        join pg_namespace n on n.oid=c.relnamespace
        where i.indisunique and n.nspname='public'`)).rows;
      const flat = rows.map((r) => r.tbl + ' ' + r.def).join('\n');
      for (const fragment of ['enrollments USING btree (profile_id, course_id)', 'quiz_attempts USING btree (profile_id, client_attempt_id)',
        'final_attempts USING btree (profile_id, client_attempt_id)', 'practice_attempts USING btree (profile_id, client_attempt_id)',
        'quiz_receipts USING btree (attempt_id)', 'notification_reads USING btree (profile_id, notification_id)',
        'course_likes USING btree (user_id, course_id)', 'study_sessions USING btree (profile_id, operation_id)']) {
        assert.ok(flat.includes(fragment), 'missing ' + fragment);
      }
    });

    await check('security_invoker catalog views work for anon after privilege hardening', async () => {
      const v = (await db.query(`select relname, array_to_string(reloptions, ',') as opts from pg_class
        where relname in ('v_course_catalog','course_like_counts')`)).rows;
      assert.equal(v.length, 2);
      for (const row of v) assert.ok(row.opts.includes('security_invoker=true'), row.relname);
      const n = await asRole(db, 'anon', (tx) => tx.query('select count(*)::int as n from public.v_course_catalog'));
      assert.ok(n.rows[0].n >= 1, 'anon must read published catalog');
      const likes = await asRole(db, 'anon', (tx) => tx.query('select count(*)::int as n from public.course_like_counts'));
      assert.equal(likes.rows[0].n, 0);
    });

    await check('foreign keys are covered by an index', async () => {
      const rows = (await db.query(`select con.conname, c.relname as tbl, con.conkey::int[] as cols,
          exists (select 1 from pg_index i where i.indrelid=con.conrelid and i.indisvalid
            and i.indkey::int[] @> con.conkey::int[]) as indexed
        from pg_constraint con join pg_class c on c.oid=con.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where con.contype='f' and n.nspname='public'`)).rows;
      const missing = rows.filter((r) => !r.indexed).map((r) => r.tbl + '.' + r.conname);
      report.facts.unindexedForeignKeys = missing;
      assert.deepEqual(missing, [], 'unindexed foreign keys');
    });

    await check('score range checks and ordering uniqueness exist', async () => {
      const checks = (await db.query(`select c.relname as tbl, pg_get_constraintdef(con.oid) as def
        from pg_constraint con join pg_class c on c.oid=con.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where con.contype='c' and n.nspname='public'
          and c.relname = any($1::text[])`,
        [['quiz_attempts', 'final_attempts', 'questions']])).rows;
      for (const table of ['quiz_attempts', 'final_attempts', 'questions']) {
        assert.ok(checks.some((r) => r.tbl === table), 'missing check constraint on ' + table);
      }
      assert.ok(checks.some((r) => /percent/i.test(r.def)), 'missing percent range check');
      const uniques = (await db.query(`select pg_get_indexdef(i.indexrelid) as def from pg_index i
        where i.indisunique`)).rows.map((r) => r.def).join('\n');
      for (const fragment of ['course_modules USING btree (course_id, "position")',
        'lessons USING btree (module_id, "position")',
        'lesson_blocks USING btree (lesson_id, "position")']) {
        assert.ok(uniques.includes(fragment) || uniques.includes(fragment.replaceAll('"', '')), 'missing ordering uniqueness: ' + fragment);
      }
      report.facts.checkConstraintSample = checks.slice(0, 40);
    });

    // ------------------------------------------------------------------
    // 0062 least-privilege direct-DML contract (V19.1 W1, A03)
    // ------------------------------------------------------------------
    await check('0062 full DML revoke and SELECT-only conversion hold on grants', async () => {
      const rows = (await db.query(`select c.relname as name,
          has_table_privilege('authenticated', c.oid, 'SELECT') as s,
          has_table_privilege('authenticated', c.oid, 'INSERT') as i,
          has_table_privilege('authenticated', c.oid, 'UPDATE') as u,
          has_table_privilege('authenticated', c.oid, 'DELETE') as d,
          has_table_privilege('anon', c.oid, 'INSERT') as anon_i
        from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='r' and c.relname = any($1::text[])`,
        [['answer_options', 'contact_messages', 'final_answers', 'practice_answers', 'practice_attempts',
          'final_attempts', 'mini_project_progress', 'notifications', 'final_answer_options']])).rows;
      const by = Object.fromEntries(rows.map((r) => [r.name, r]));
      // contact_messages is a 0001-era legacy table; the replay chain (0012+) may not carry it at all.
      // Its hosted ACL was probed read-only (hosted-2026-12-14: zero anon/authenticated grants), and
      // 0062 must therefore guard that revoke with to_regclass — absence satisfies the invariant.
      report.facts.contactMessagesInReplay = Boolean(by.contact_messages);
      for (const t of ['answer_options', 'final_answers', 'practice_answers', 'practice_attempts']) {
        const r = by[t];
        assert.ok(r, 'table missing from replay: ' + t);
        assert.equal(Boolean(r.s || r.i || r.u || r.d), false, t + ': authenticated keeps direct DML after 0062');
      }
      if (by.contact_messages) {
        assert.equal(Boolean(by.contact_messages.s || by.contact_messages.i || by.contact_messages.u || by.contact_messages.d), false,
          'contact_messages: authenticated DML must be revoked');
        assert.equal(by.contact_messages.anon_i, false, 'contact_messages anon INSERT must be revoked');
      }
      for (const t of ['final_attempts', 'mini_project_progress', 'notifications', 'final_answer_options']) {
        const r = by[t];
        assert.ok(r, 'table missing from replay: ' + t);
        assert.equal(r.s, true, t + ': client SELECT must survive 0062/0064');
        assert.equal(Boolean(r.i || r.u || r.d), false, t + ': authenticated write survives 0062/0064');
      }
    });

    await check('revoked writes are refused at runtime and select-only paths still read', async () => {
      const student = '00000000-0000-4000-8000-000000000010';
      await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'leastpriv@example.test',now()) on conflict (id) do nothing", [student]);
      const denied = async (sqlText, args) => assert.rejects(
        asRole(db, 'authenticated', (tx) => tx.query(sqlText, args || []), student),
        (error) => error.code === '42501' && /permission denied for table/.test(error.message),
        'expected privilege denial (not RLS): ' + sqlText);
      await denied('insert into public.notifications default values');
      await denied('insert into public.final_answers default values');
      await denied('delete from public.practice_attempts');
      await denied('update public.mini_project_progress set profile_id = profile_id');
      await denied('select count(*)::int as n from public.answer_options');
      if ((await db.query("select to_regclass('public.contact_messages') as r")).rows[0].r) {
        await denied('select count(*)::int as n from public.contact_messages');
      }
      // Reads that must survive the SELECT-only conversion.
      for (const sqlText of ['select count(*)::int as n from public.notifications',
        'select count(*)::int as n from public.final_attempts',
        'select count(*)::int as n from public.mini_project_progress']) {
        const ok = await asRole(db, 'authenticated', (tx) => tx.query(sqlText), student);
        assert.equal(typeof ok.rows[0].n, 'number', 'read failed: ' + sqlText);
      }
    });

    await check('0062 standing rule: authenticated writes stay within the caller-backed allowlist', async () => {
      // Any future migration that hands authenticated direct write DML to a table not listed
      // here fails this guard. Entries need a mobile caller (docs/qoder-v19-discovery/14_*.md §1)
      // or an explicit pending-RPC deferral (§5). Removing an entry without retiring the grant fails too.
      const rows = (await db.query(`select c.relname as name from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='r'
          and (has_table_privilege('authenticated', c.oid, 'INSERT')
            or has_table_privilege('authenticated', c.oid, 'UPDATE')
            or has_table_privilege('authenticated', c.oid, 'DELETE')) order by 1`)).rows;
      const liveNames = rows.map((r) => r.name);
      report.facts.authenticatedWritable = liveNames;
      const errors = evaluateWritableAllowlist(liveNames);
      assert.deepEqual(errors, [], errors.join('; '));
    });

    await check('0062 re-grant scan: no later migration restores authenticated/PUBLIC DML on the eight revoked tables', async () => {
      const findings = regrantFindings();
      report.facts.regrantFindings = findings;
      assert.deepEqual(findings, [], 'silent re-grant detected: ' + findings.join(' ; '));
    });

    await check('0063 atomic RPCs are SECURITY DEFINER, search_path-pinned, and operation_idempotency is RLS-locked', async () => {
      const expected0063Rpcs = [
        'api_save_learning_note_v2',
        'api_delete_learning_note_v2',
        'api_restore_course_v2',
        'api_create_announcement_v2',
        'api_save_learning_path_v2',
        'api_save_course_final_v2',
        'api_set_course_final_published_v2',
        'api_save_lesson_blocks_v2',
        'enroll_course_self',
        'api_quiz_submit',
        'api_practice_submit',
        'api_final_submit',
        'api_final_result',
      ];
      const procs = (await db.query(`select p.proname as name, p.prosecdef, p.proconfig,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
          has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
          has_function_privilege('public', p.oid, 'EXECUTE') as pub_exec
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = any($1::text[])`, [expected0063Rpcs])).rows;
      for (const name of expected0063Rpcs) {
        const row = procs.find((r) => r.name === name);
        assert.ok(row, 'missing 0063 routine: ' + name);
        assert.equal(row.prosecdef, true, name + ' must be SECURITY DEFINER');
        assert.ok((row.proconfig || []).some((c) => /search_path=pg_catalog/i.test(c)), name + ' must pin search_path');
        assert.equal(row.auth_exec, true, name + ' must grant EXECUTE to authenticated');
        assert.equal(row.anon_exec, false, name + ' must revoke EXECUTE from anon');
        assert.equal(row.pub_exec, false, name + ' must revoke EXECUTE from PUBLIC');
      }
      const oi = (await db.query(`select c.relrowsecurity as rls,
          (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'operation_idempotency') as policies,
          has_table_privilege('anon', c.oid, 'SELECT') as anon_s,
          has_table_privilege('authenticated', c.oid, 'SELECT') as auth_s,
          has_table_privilege('authenticated', c.oid, 'INSERT') as auth_i
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'operation_idempotency'`)).rows[0];
      assert.equal(oi.rls, true, 'operation_idempotency must have RLS enabled');
      assert.equal(oi.policies, 0, 'operation_idempotency must have zero client policies');
      assert.equal(oi.anon_s || oi.auth_s || oi.auth_i, false, 'operation_idempotency must revoke all client privileges');
    });

    report.checks = results;
    report.status = results.every((r) => r.pass) ? 'PASS' : 'FAIL';
    fs.mkdirSync(path.dirname(reportFile), { recursive: true });
    fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
    console.log('\n' + report.status + ' — ' + results.length + ' checks');
  } finally {
    await db.close();
  }
}

if (require.main === module) main().catch((error) => {
  report.checks = results;
  report.status = 'FAIL';
  fs.mkdirSync(path.dirname(reportFile), { recursive: true });
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
  console.error(error);
  process.exit(1);
});

module.exports = {
  regrantFindings,
  REVOKED_0062_TABLES,
  resolveReportPath,
  TRACKED_REPORT,
  SCRATCH_REPORT,
  AUTHENTICATED_WRITABLE_ALLOWLIST,
  PENDING_WEB_REVIEW,
  FROZEN_PENDING_WEB_CEILING,
  evaluateWritableAllowlist,
};
