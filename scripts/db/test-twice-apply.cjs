#!/usr/bin/env node
/*
 * V19-84 twice-apply rehearsal (W1.8 commit-2 acceptance test).
 *
 * Proves the guarded batch is re-run-safe against the exact wedge class the
 * guards exist for: a step whose DDL committed but whose ledger row did not
 * (runner died / session dropped between per-step COMMIT and the next step),
 * so the operator re-pastes steps against a database where they ALREADY ran.
 *
 * Method: boot PGlite on the same baseline chain the security-audit harness
 * uses (role-and-content-fixtures -> web baseline -> 0012-0035 -> v13 stub ->
 * named v13f/v14/v14f), create the CLI ledger table, then apply every staged
 * PRIMARY-ARTIFACT step blob from stage.stepSql() (BEGIN; SET LOCAL
 * lock_timeout; unwrapped body; ledger INSERT ON CONFLICT DO NOTHING; COMMIT;)
 * in batch order — PASS 1, then replay the identical blobs again as PASS 2
 * without touching anything in between. Exit 0 both passes AND an identical
 * catalog snapshot (policies, triggers, indexes, columns, constraints,
 * routines, ledger rows) between the end of pass 1 and pass 2 is the proof.
 *
 * Local PGlite only. Never contacts a hosted database. Writes nothing outside
 * .argon/w1 (report JSON, opt-in via BEUN_TWICE_APPLY_REPORT).
 *
 * Usage: node scripts/db/test-twice-apply.cjs
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { PGlite } = require('@electric-sql/pglite');
const stage = require('./stage-hosted-batch.cjs');

const root = path.resolve(__dirname, '../..');
const migrationDir = path.join(root, 'supabase', 'migrations');
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '..', 'BEUN Academy Web', 'supabase', 'migrations');

function fail(msg) { console.error('FAIL ' + msg); process.exit(1); }

async function main() {
  if (!fs.existsSync(sharedDir)) fail('shared web baseline dir missing: ' + sharedDir);
  const sharedFiles = fs.readdirSync(sharedDir).filter((n) => /^\d{12}_.*\.sql$/.test(n)).sort();
  const appFiles = fs.readdirSync(migrationDir)
    .filter((n) => /^00(?:1[2-9]|2\d|3[0-5])_.*\.sql$/.test(n)).sort();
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

  const db = new PGlite();
  // ---- baseline (mirrors test-migration-security-audit.cjs boot) ----
  await db.exec(fs.readFileSync(path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql'), 'utf8'));
  await db.exec('ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS is_sso_user boolean NOT NULL DEFAULT false;');
  await db.exec(fs.readFileSync(path.join(sharedDir, sharedFiles[0]), 'utf8'));
  await db.exec(`
    INSERT INTO public.categories(id,slug,name) VALUES ('existing','existing','Existing catalogue');
    INSERT INTO public.courses(id,slug,category_id,title,published)
      SELECT id,id,'existing','Existing course',true
      FROM unnest(ARRAY['course-beun-cybersec-101','course-beun-linux-101','course-beun-network-101']) AS courses(id);
  `);
  for (const f of sharedFiles.slice(1)) await db.exec(fs.readFileSync(path.join(sharedDir, f), 'utf8'));
  const bootstrap = fs.readFileSync(path.join(migrationDir, '0004_rls_grants_views_and_triggers.sql'), 'utf8');
  for (const name of ['is_content_manager', 'guard_profile_role']) {
    const body = bootstrap.split('CREATE OR REPLACE FUNCTION public.' + name + '(')[1].split('$$;')[0];
    await db.exec('CREATE OR REPLACE FUNCTION public.' + name + '(' + body + '$$;');
  }
  await db.exec(`CREATE TRIGGER trg_profiles_guard_role BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();`);
  for (const f of appFiles) await db.exec(fs.readFileSync(path.join(migrationDir, f), 'utf8'));
  for (const [prefix, table] of [['0001', 'user_preferences'], ['0002', 'user_levels']]) {
    const file = fs.readdirSync(migrationDir).find((n) => n.startsWith(prefix + '_'));
    const sql = fs.readFileSync(path.join(migrationDir, file), 'utf8');
    const declaration = 'CREATE TABLE IF NOT EXISTS public.' + table + ' (';
    await db.exec(declaration + sql.split(declaration)[1].split(';')[0] + ';');
  }
  // Test-only stand-in for the hosted-only web v13 migrations (audit precedent).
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
  for (const f of namedOrder) await db.exec(fs.readFileSync(path.join(migrationDir, f), 'utf8'));

  // The CLI ledger, as it exists on hosted.
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS supabase_migrations;
    CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
      version text PRIMARY KEY, name text,
      statement text, created_at timestamptz DEFAULT now()
    );
  `);

  // ---- every PRIMARY-ARTIFACT step blob from the live generator, in apply order ----
  // The expected set is derived, not hardcoded: staging additions/removals (e.g. tail
  // 0063/0064) flow through stage.allEntries() without editing this harness.
  const entries = stage.allEntries();
  const steps = entries.map(([key, version]) => {
    const sourcePath = stage.sourceFile(key);
    return { version, source: path.basename(sourcePath), sql: stage.stepSql(sourcePath, path.basename(sourcePath), version) };
  });
  assert.ok(steps.length > 0, 'expected at least one staged step, got 0');
  assert.equal(steps.length, entries.length, 'staged step list drifted from generator entries');
  assert.equal(new Set(steps.map((s) => s.version)).size, steps.length, 'duplicate staged versions in generator entries');

  const snapshotSql = `
    select 'policy' as k, schemaname||'.'||tablename||'.'||policyname||coalesce(roles::text,'')||cmd||coalesce(qual,'')||coalesce(with_check,'') as v from pg_policies
    union all select 'trigger', tgrelid::regclass::text||'.'||tgname||'|'||pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
    union all select 'index', schemaname||'.'||tablename||'.'||indexname||'|'||indexdef from pg_indexes where schemaname in ('public','app_private','storage')
    union all select 'column', table_schema||'.'||table_name||'.'||column_name||'|'||coalesce(domain_name, data_type)||'|'||is_nullable||'|'||coalesce(column_default,'') from information_schema.columns where table_schema in ('public','app_private')
    union all select 'constraint', conrelid::regclass::text||'.'||conname||'|'||pg_get_constraintdef(oid) from pg_constraint where connamespace in ('public'::regnamespace,'app_private'::regnamespace)
    union all select 'routine', pronamespace::regnamespace::text||'.'||proname||'|'||pg_get_function_identity_arguments(oid) from pg_proc where pronamespace in ('public'::regnamespace,'app_private'::regnamespace)
    order by 1,2`;
  async function snapshot() {
    const rows = (await db.query(snapshotSql)).rows;
    const ledger = (await db.query('select version, name from supabase_migrations.schema_migrations order by version')).rows;
    return JSON.stringify({ rows, ledger });
  }

  async function applyPass(pass) {
    for (const s of steps) {
      try { await db.exec(s.sql); }
      catch (e) { fail(`pass ${pass} step ${s.version} (${s.source}): ${e.message}`); }
    }
    // 20261213130000's whole purpose is recording the pre-CLI '0035' row, and
    // 20261213150000 self-records a hosted-only v13 marker — bodies legitimately
    // write extra ledger rows beyond their own wrapper insert. Assert every
    // staged version is present and the total is stable across passes.
    const versions = new Set((await db.query('select version from supabase_migrations.schema_migrations')).rows.map((r) => r.version));
    for (const s of steps) assert.ok(versions.has(s.version), `pass ${pass}: ledger missing row for staged version ${s.version}`);
    const n = (await db.query('select count(*)::int as n from supabase_migrations.schema_migrations')).rows[0].n;
    console.log(`PASS pass ${pass}: ${steps.length} steps applied; ledger rows = ${n} (${steps.length} staged + in-file self-recorded)`);
    return snapshot();
  }

  const snap1 = await applyPass(1);
  const snap2 = await applyPass(2);
  assert.equal(snap2, snap1, 'catalog/ledger drifted between pass 1 and pass 2 — guards not a clean no-op');
  console.log('PASS twice-apply: identical catalog + ledger snapshot after re-run (guards are re-run-safe no-ops)');

  if (process.env.BEUN_TWICE_APPLY_REPORT) {
    fs.mkdirSync(path.dirname(process.env.BEUN_TWICE_APPLY_REPORT), { recursive: true });
    fs.writeFileSync(process.env.BEUN_TWICE_APPLY_REPORT, JSON.stringify({
      status: 'PASS', steps: steps.length, passes: 2,
      snapshotDigest: require('node:crypto').createHash('sha256').update(snap1).digest('hex'),
      snapshotRows: JSON.parse(snap1).rows.length,
    }, null, 2));
  }
  await db.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('FAIL', e.message); process.exit(1); });
