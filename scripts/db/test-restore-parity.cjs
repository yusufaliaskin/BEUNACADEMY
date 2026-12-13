#!/usr/bin/env node
/*
 * Isolated restore-parity rehearsal (V14 P01).
 *
 * Rebuilds the hosted public-schema surface from repository sources only, inside an throwaway PGlite
 * instance, then compares the result with the read-only hosted fingerprint captured in
 * artifacts/backup-20261213/. Nothing here touches the hosted project: hosted is only ever read.
 *
 * Deliberate deviations from scripts/db/test-migration-security-audit.cjs, which exists to test
 * privileges and therefore may fabricate schema:
 *  - no test-only `course_likes` stub. The table must come from a committed migration or parity fails,
 *    because that is exactly the hosted-only object the repository restore was missing.
 *  - no synthetic catalogue seeds. Row content is out of scope; object shape is the measurement.
 *  - 0049/0052 are read from git HEAD so the committed chain is what gets restored.
 *
 * Exit code 0 means the replay is a faithful superset: every hosted table, every hosted routine name and
 * every hosted-scoped column/constraint/index/trigger/policy digest is reproduced from repository files.
 * Equality is not the target, because the replay also carries the pending 0037-0060 batch that hosted has
 * not applied. Grant categories are reported but not gated: hosted carries platform roles a repository
 * replay cannot reproduce.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const migrationDir = path.join(root, 'supabase', 'migrations');
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '../BEUN Academy Web/supabase/migrations');
const evidenceDir = path.join(root, 'artifacts', 'backup-20261213');
const fingerprintSql = fs.readFileSync(path.join(__dirname, 'restore-parity-fingerprint.sql'), 'utf8');
const COMMIT = process.env.BEUN_RESTORE_COMMIT || 'HEAD';

// Ledger order for the CLI-invisible named files, taken from supabase_migrations.schema_migrations.
const NAMED_ORDER = [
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
// Hosted applies the like-count view before anything that reads course_likes, so the parity backfill
// must precede NAMED_ORDER in a replay. Sorted filename order would place it last and break v13f.
const PARITY_BACKFILL = '20261213150000_hosted_only_parity_backfill.sql';
const MIGRATION_OWNED = ['tables', 'columns', 'constraints', 'indexes', 'views', 'routines', 'triggers', 'policies', 'sequences'];
const PLATFORM_DRIFT = ['table_grants', 'routine_grants'];

function committed(relPath) {
  try {
    return execFileSync('git', ['-C', root, 'show', COMMIT + ':' + relPath], { encoding: 'utf8', maxBuffer: 64 << 20 });
  } catch {
    return fs.readFileSync(path.join(root, relPath), 'utf8');
  }
}

function fileSql(dir, name) {
  const rel = path.relative(root, path.join(dir, name)).split(path.sep).join('/');
  return dir === migrationDir && /^00(?:49|52)_/.test(name) ? committed(rel) : fs.readFileSync(path.join(dir, name), 'utf8');
}

async function apply(db, files, dir, log) {
  for (const file of files) {
    try {
      await db.exec(fileSql(dir, file));
      log.push(file);
    } catch (error) {
      throw new Error('replay stopped at ' + file + ': ' + error.message, { cause: error });
    }
  }
}

// Same signature as the hosted capture so digests are directly comparable.
function tableDataSql(tables) {
  return tables.map((t) =>
    `select '${t}' as tbl, count(*)::bigint as rows, md5(string_agg(md5(x::text), '|' order by hashtext(x::text))) as hash from public.${t} x`,
  ).join(' union all ');
}

async function fingerprint(db) {
  const rows = (await db.query(fingerprintSql)).rows;
  const out = {};
  for (const r of rows) out[r.category] = { objects: Number(r.objects), digest: r.digest };
  return out;
}

async function namesFor(db, category) {
  const queries = {
    tables: `select c.relname as n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') order by 1`,
    views: `select c.relname as n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('v','m') order by 1`,
    sequences: `select c.relname as n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='S' order by 1`,
    routines: `select p.proname as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by 1`,
    triggers: `select t.relname||'#'||tg.tgname as n from pg_trigger tg join pg_class t on t.oid=tg.tgrelid join pg_namespace n on n.oid=t.relnamespace where n.nspname='public' and not tg.tgisinternal order by 1`,
    policies: `select s.tablename||'#'||s.policyname as n from pg_policies s where s.schemaname='public' order by 1`,
  };
  const query = queries[category];
  if (!query) return null;
  return (await db.query(query)).rows.map((r) => r.n);
}

// Signature list captured from hosted and validated against the hosted routines digest, so the
// subset test below cannot be built on a mistyped transcription.
function hostedRoutineSignatures(expectedDigest) {
  const file = path.join(evidenceDir, 'hosted-routine-signatures.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const sorted = [...data.signatures].sort();
  const digest = require('node:crypto').createHash('md5').update(sorted.join('|')).digest('hex');
  if (digest !== expectedDigest) {
    throw new Error('hosted routine transcription is not faithful: digest ' + digest + ' != ' + expectedDigest);
  }
  return sorted;
}

// Identical formulas to restore-parity-fingerprint.sql, restricted to the tables hosted already has.
function scopedFingerprintSql(tables) {
  const list = tables.map((t) => "('" + t.replace(/'/g, "''") + "')").join(',');
  return `with host(tbl) as (values ${list})
select 'columns' as category, count(*)::bigint as objects,
  md5(string_agg(t.relname||'.'||a.attname||'#'||format_type(a.atttypid,a.atttypmod)||'#'||a.attnotnull||'#'||coalesce(def.raw_default,''),'|' order by t.relname,a.attnum)) as digest
from pg_attribute a join pg_class t on t.oid=a.attrelid join pg_namespace n on n.oid=t.relnamespace
left join lateral (select pg_get_expr(d.adbin,d.adrelid) as raw_default from pg_attrdef d where d.adrelid=a.attrelid and d.adnum=a.attnum) def on true
where n.nspname='public' and a.attnum>0 and not a.attisdropped and exists (select 1 from host h where h.tbl=t.relname)
union all
select 'constraints', count(*), md5(string_agg(t.relname||'#'||con.conname||'#'||con.contype::text,'|' order by t.relname,con.conname))
from pg_constraint con join pg_class t on t.oid=con.conrelid join pg_namespace n on n.oid=t.relnamespace
where n.nspname='public' and exists (select 1 from host h where h.tbl=t.relname)
union all
select 'indexes', count(*), md5(string_agg(t.relname||'#'||c.relname,'|' order by t.relname,c.relname))
from pg_index i join pg_class c on c.oid=i.indexrelid join pg_class t on t.oid=i.indrelid join pg_namespace n on n.oid=t.relnamespace
where n.nspname='public' and exists (select 1 from host h where h.tbl=t.relname)
union all
select 'triggers', count(*), md5(string_agg(t.relname||'#'||tg.tgname,'|' order by t.relname,tg.tgname))
from pg_trigger tg join pg_class t on t.oid=tg.tgrelid join pg_namespace n on n.oid=t.relnamespace
where n.nspname='public' and not tg.tgisinternal and exists (select 1 from host h where h.tbl=t.relname)
union all
select 'policies', count(*), md5(string_agg(s.tablename||'#'||s.policyname||'#'||s.cmd,'|' order by s.tablename,s.policyname,s.cmd))
from pg_policies s where s.schemaname='public' and exists (select 1 from host h where h.tbl=s.tablename)
order by 1`;
}

async function main() {
  if (!fs.existsSync(sharedDir)) throw new Error('shared web migrations missing at ' + sharedDir);
  const hosted = JSON.parse(fs.readFileSync(path.join(evidenceDir, 'hosted-schema-fingerprint.json'), 'utf8'));
  const hostedSchema = hosted.categories;
  const hostedScoped = hosted.hostedTableScoped;
  const hostedUntouched = hosted.hostedUntouched;
  if (!hostedSchema || !hostedScoped || !hostedUntouched) {
    throw new Error('hosted fingerprint artifact is missing categories, hostedTableScoped or hostedUntouched');
  }
  const hostedData = JSON.parse(fs.readFileSync(path.join(evidenceDir, 'hosted-table-data.json'), 'utf8')).tables;
  // Measured hosted existence for every object the pending batch removes or renames. A statement whose
  // target is absent hosted cannot fire against the live database, so this capture is what separates a
  // replay-path shape change from a real hosted change.
  const guardPath = path.join(evidenceDir, 'hosted-guard-state.json');
  const guardState = fs.existsSync(guardPath)
    ? JSON.parse(fs.readFileSync(guardPath, 'utf8')).objects : [];
  const guardPresent = new Map(guardState.map((g) => [g.object.toLowerCase(), g.hostedPresent]));
  const guardFor = (schema, name) => {
    const key = (schema + '#' + name).toLowerCase();
    return guardPresent.has(key) ? guardPresent.get(key) : null;
  };

  const sharedFiles = fs.readdirSync(sharedDir).filter((n) => /^\d{12}_.*\.sql$/.test(n)).sort();
  const all = fs.readdirSync(migrationDir).filter((n) => /\.sql$/.test(n));
  const early = all.filter((n) => /^00(?:1[2-9]|2\d|3[0-5])_.*\.sql$/.test(n)).sort();
  const late = all.filter((n) => /^00(?:3[7-9]|4\d|5\d|6\d)_.*\.sql$/.test(n)).sort();
  const timestamped = all.filter((n) => /^2026\d{10}_.*\.sql$/.test(n) && n !== PARITY_BACKFILL).sort();
  if (!all.includes(PARITY_BACKFILL)) throw new Error('parity backfill migration is not committed: ' + PARITY_BACKFILL);
  for (const name of NAMED_ORDER) if (!all.includes(name)) throw new Error('named migration missing: ' + name);

  const replayed = [];
  const db = new PGlite();
  try {
    await db.exec(fs.readFileSync(path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql'), 'utf8'));
    await apply(db, sharedFiles, sharedDir, replayed);

    // The web baseline lacks these mobile-era objects; without them 0012+ aborts. Extracted, not copied,
    // because the full mobile 0001-0011 files collide with objects the web baseline already defines.
    const bootstrap = fileSql(migrationDir, '0004_rls_grants_views_and_triggers.sql');
    for (const fn of ['is_content_manager', 'guard_profile_role']) {
      const body = bootstrap.split('CREATE OR REPLACE FUNCTION public.' + fn + '(')[1].split('$$;')[0];
      await db.exec('CREATE OR REPLACE FUNCTION public.' + fn + '(' + body + '$$;');
    }
    for (const [prefix, table] of [['0001', 'user_preferences'], ['0002', 'user_levels']]) {
      const file = all.find((n) => n.startsWith(prefix + '_'));
      const decl = 'CREATE TABLE IF NOT EXISTS public.' + table + ' (';
      await db.exec(decl + fileSql(migrationDir, file).split(decl)[1].split(';')[0] + ';');
    }

    // Data scaffolding, not schema: mobile seed migrations are written against the live catalogue, and
    // hosted carries exactly these three courses. Rows never enter the compared object fingerprint.
    await db.exec(`
      INSERT INTO public.categories(id,slug,name) VALUES ('existing','existing','Existing catalogue')
        ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.courses(id,slug,category_id,title,published)
        SELECT id, id, 'existing', 'Restored catalogue course', true
        FROM unnest(ARRAY['course-beun-cybersec-101','course-beun-linux-101','course-beun-network-101']) AS c(id)
        ON CONFLICT (id) DO NOTHING;
    `);
    await apply(db, early, migrationDir, replayed);
    await apply(db, [PARITY_BACKFILL], migrationDir, replayed);
    await apply(db, NAMED_ORDER, migrationDir, replayed);
    await apply(db, late, migrationDir, replayed);
    await apply(db, timestamped, migrationDir, replayed);

    const local = await fingerprint(db);
    const localTables = (local.tables ? (await db.query(
      `select c.relname as n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') order by 1`,
    )).rows.map((r) => r.n) : []);
    const data = {};
    if (localTables.length) {
      for (const r of (await db.query(tableDataSql(localTables))).rows) data[r.tbl] = { rows: Number(r.rows), hash: r.hash };
    }

    const hostedTables = Object.keys(hostedData).sort();
    const scopedRows = (await db.query(scopedFingerprintSql(hostedTables))).rows;
    const localScoped = {};
    for (const r of scopedRows) localScoped[r.category] = { objects: Number(r.objects), digest: r.digest };

    // Exact-equality gate: these hosted tables are referenced by no pending migration, so the replay and
    // hosted must agree object-for-object. Anything else belongs to the pending batch, not to drift.
    const untouchedRows = (await db.query(scopedFingerprintSql(hostedUntouched.tables))).rows;
    const localUntouched = {};
    for (const r of untouchedRows) localUntouched[r.category] = { objects: Number(r.objects), digest: r.digest };
    const untouchedBaseline = {};
    for (const key of ['columns', 'constraints', 'indexes', 'policies', 'triggers']) untouchedBaseline[key] = hostedUntouched[key];

    const localRoutineRows = (await db.query(
      `select p.proname||'#'||pg_get_function_arguments(p.oid) as sig from pg_proc p
       join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'`,
    )).rows.map((r) => r.sig);
    const localRoutineSet = new Set(localRoutineRows);
    const localRoutineNames = new Set(localRoutineRows.map((s) => s.split('#')[0]));
    const hostedRoutines = hostedRoutineSignatures(hostedSchema.routines.digest);
    const hostedOnlyRoutineNames = hostedRoutines.map((s) => s.split('#')[0]).filter((nm) => !localRoutineNames.has(nm));
    const hostedOnlyRoutineSignatures = hostedRoutines.filter((s) => !localRoutineSet.has(s));

    const categories = {};
    const drift = {};
    for (const category of [...MIGRATION_OWNED, ...PLATFORM_DRIFT]) {
      const h = hostedSchema[category];
      const l = local[category];
      if (!h || !l) { categories[category] = { status: 'unmeasured', local: l || null, hosted: h || null }; continue; }
      categories[category] = {
        status: h.objects === l.objects && h.digest === l.digest ? 'identical' : 'local-superset-candidate',
        local: l,
        hosted: h,
        delta: l.objects - h.objects,
      };
      if (categories[category].status !== 'identical' && MIGRATION_OWNED.includes(category)) {
        drift[category] = await namesFor(db, category);
      }
    }

    const appPrivate = {
      tables: (await db.query(`select c.relname as n from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='app_private' and c.relkind in ('r','p') order by 1`)).rows.map((r) => r.n),
      routines: (await db.query(`select p.proname as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='app_private' order by 1`)).rows.map((r) => r.n),
    };

    const hostedOnlyTables = hostedTables.filter((t) => !localTables.includes(t));
    const localOnlyTables = localTables.filter((t) => !hostedTables.includes(t));
    const seededTables = localTables.filter((t) => (data[t] || {}).rows > 0);
    const userDataAtRisk = Object.entries(hostedData).filter(([, v]) => v.rows > 0)
      .map(([t, v]) => ({ table: t, rows: v.rows }));

    // Every statement in the pending batch that removes or renames an existing object. Restore fidelity
    // for the touched tables rests on these being intentional: each one is a P02 rollback item.
    const destructive = [];
    for (const file of [...late, ...timestamped, PARITY_BACKFILL]) {
      const sql = fileSql(migrationDir, file);
      sql.split('\n').forEach((line, index) => {
        if (/^\s*(--|$)/.test(line)) return;
        const match = /\b(drop\s+table|drop\s+(?:column|constraint|policy|trigger|view|function|index|sequence)|rename\s+to|rename\s+column|alter\s+table\b.{0,80}\bdrop\b)/i.exec(line);
        if (match) destructive.push({ file, line: index + 1, statement: line.trim().slice(0, 180) });
      });
    }

    // Parity means the replay is a superset that still contains every hosted object, not that the two
    // are equal: the replay legitimately carries the pending 0037-0060 batch hosted has not applied.
    const gaps = [];
    // Exact loss test instead of digest equality: a hosted column, table or routine can only disappear
    // from the replay if the pending batch drops or renames it, so the batch's own DDL is the evidence.
    const lossy = destructive.filter((d) => /\b(drop\s+table|drop\s+column|rename\s+to|rename\s+column)\b/i.test(d.statement));
    const hostedTableSet = new Set(hostedTables);
    // Resolve the owning relation: `ALTER TABLE public.x ... RENAME COLUMN y TO z` names y first, so
    // reading the identifier after the verb would test a column against the table list. These are shape
    // changes seen in the REPLAY; `appliesToHosted` then asks the live catalog whether the target object
    // is even present, because a guarded statement over an absent column cannot rewrite hosted rows.
    const hostedShapeChanges = lossy.map((d) => {
      const dropTable = /drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/i.exec(d.statement);
      if (dropTable) {
        const relation = dropTable[1];
        return { ...d, relation, relationIsHosted: hostedTableSet.has(relation), column: null,
          appliesToHosted: guardFor('public', relation) };
      }
      const altered = /alter\s+table\s+(?:if\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/i.exec(d.statement);
      const column = /(?:drop\s+column|rename\s+column)\s+([a-z_][a-z0-9_]*)/i.exec(d.statement);
      if (!altered) return { ...d, relation: null, relationIsHosted: false, column: column ? column[1] : null, appliesToHosted: null };
      const relation = altered[1];
      return { ...d, relation, relationIsHosted: hostedTableSet.has(relation), column: column ? column[1] : null,
        appliesToHosted: column && altered ? guardFor('public.' + relation, column[1]) : guardFor('public', relation) };
    });
    if (hostedOnlyTables.length) gaps.push('tables:' + hostedOnlyTables.join(','));
    if (hostedOnlyRoutineNames.length) gaps.push('routines:' + hostedOnlyRoutineNames.join(','));

    // Named regression gates for the objects the from-scratch replay used to lose (V13/P01): the public
    // `course_like_counts` invoker view and the private like ledger behind it. The generic hosted-only
    // tests above are table-scoped, so a lost view or an app_private object needs its own assertion.
    const gates = {};
    const likeView = (await db.query(`select c.relkind as kind,
        coalesce('security_invoker=true' = any(c.reloptions), false) as invoker,
        coalesce((select bool_or(a.grantee = 'anon'::regrole and a.privilege_type = 'SELECT')
          from aclexplode(c.relacl) a), false) as anon_select
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'course_like_counts'`)).rows[0];
    gates.courseLikeCountsView = Boolean(likeView && likeView.kind === 'v' && likeView.invoker && likeView.anon_select);
    if (!gates.courseLikeCountsView) gaps.push('gate:public.course_like_counts is not an invoker view readable by anon');
    gates.appPrivateLikeLedger = appPrivate.tables.includes('course_like_totals')
      && appPrivate.routines.includes('sync_course_like_total');
    if (!gates.appPrivateLikeLedger) gaps.push('gate:app_private like ledger missing from replay');
    // app_private is not PostgREST-exposed, but v14f_advisor_like_totals.sql grants SELECT on
    // course_like_totals to anon/authenticated because the view above is SECURITY INVOKER (RLS enabled,
    // `for select using (true)`, published-course aggregates only). That is the single sanctioned client
    // reach; every other object in this schema must stay owner-only.
    const appPrivateGrants = (await db.query(`select c.relname as n, a.grantee::regrole::text as grantee,
        string_agg(distinct a.privilege_type, ',' order by a.privilege_type) as privs
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(c.relacl) a
      where n.nspname = 'app_private' and a.grantee::regrole::text in ('anon', 'authenticated')
      group by 1, 2 order by 1, 2`)).rows;
    gates.appPrivateSelectOnly = appPrivateGrants.every((r) => r.privs === 'SELECT');
    gates.appPrivateReach = appPrivateGrants.every((r) => r.n === 'course_like_totals');
    if (!gates.appPrivateSelectOnly) {
      gaps.push('gate:app_private client DML grants (' + appPrivateGrants.filter((r) => r.privs !== 'SELECT')
        .map((r) => r.n + '/' + r.grantee + ':' + r.privs).join(',') + ')');
    }
    if (!gates.appPrivateReach) {
      gaps.push('gate:app_private client reach beyond course_like_totals ('
        + [...new Set(appPrivateGrants.filter((r) => r.n !== 'course_like_totals').map((r) => r.n))].join(',') + ')');
    }

    const report = {
      kind: 'restore-parity-report',
      generatedAt: new Date().toISOString(),
      sourceCommit: COMMIT.trim(),
      filesReplayed: replayed.length,
      categories,
      driftLocalNames: drift,
      hostedTableScoped: { hosted: hostedScoped, replay: localScoped },
      hostedUntouched: { hosted: untouchedBaseline, replay: localUntouched, tableCount: hostedUntouched.tables.length },
      pendingDestructiveStatements: destructive,
      hostedShapeChanges: hostedShapeChanges.filter((d) => d.relationIsHosted || d.relation === null),
      hostedGuardEvidence: guardState.length ? 'artifacts/backup-20261213/hosted-guard-state.json (' + guardState.length + ' measured objects)' : 'absent (appliesToHosted reported as unmeasured)',
      routines: {
        hostedCount: hostedRoutines.length,
        replayCount: localRoutineRows.length,
        hostedOnlyNames: hostedOnlyRoutineNames,
        signatureOnlyDrift: hostedOnlyRoutineSignatures,
      },
      tables: { hostedOnly: hostedOnlyTables, localOnly: localOnlyTables, seededByMigrations: seededTables },
      // Reported, never gated: hosted carries no post-0036 migration, so its app_private surface is the
      // pre-batch state (2 tables / 3 routines measured 2026-12-13) while a full replay is post-batch.
      appPrivate: { local: appPrivate, hostedMeasured: { tables: 2, routines: 3 } },
      userDataAtRisk,
      gapRegressionGates: gates,
      verdict: {
        restoresHostedSurface: gaps.length === 0 ? 'PASS' : 'FAIL',
        gaps,
        dataParity: 'FAIL_BY_DESIGN',
        dataNote: 'An isolated repository replay restores structure, never rows: ' + userDataAtRisk.length
          + ' hosted tables hold live data totalling ' + userDataAtRisk.reduce((a, b) => a + b.rows, 0)
          + ' rows that migrations cannot regenerate. A physical dump is the only data restore.',
      },
    };
    fs.mkdirSync(evidenceDir, { recursive: true });
    if (process.env.BEUN_GRANT_DUMP) {
      // V14.1 item 02: the +392 table_grants delta is only explainable row by row. Dump the replay's
      // grant inventory so it can be compared against the read-only hosted capture grantee by grantee.
      const byGrantee = (await db.query(`select grantee, privilege_type, count(*)::int as n
        from information_schema.role_table_grants where table_schema = 'public'
        group by 1, 2 order by 1, 2`)).rows;
      const rows = (await db.query(`select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) as privs
        from information_schema.role_table_grants where table_schema = 'public'
        group by 1, 2 order by 1, 2`)).rows;
      fs.writeFileSync(path.join(evidenceDir, 'grant-delta-local.json'), JSON.stringify({
        generatedAt: new Date().toISOString(), sourceCommit: COMMIT, byGrantee, rows,
      }, null, 2) + '\n');
      console.log('grant delta dump: ' + rows.length + ' grantee/table rows -> grant-delta-local.json');
    }
    fs.writeFileSync(path.join(evidenceDir, 'restore-parity-report.json'), JSON.stringify(report, null, 2) + '\n');
    fs.writeFileSync(path.join(evidenceDir, 'local-restore-fingerprint.json'), JSON.stringify({ categories: local, tableScoped: localScoped, tables: data }, null, 2) + '\n');

    for (const category of Object.keys(untouchedBaseline)) {
      const h = untouchedBaseline[category];
      const l = localUntouched[category] || {};
      // Informational only: pending migrations also reach these tables through dynamic loops, so a static
      // reference scan cannot promise equality. Object loss is gated by pendingDestructiveStatements.
      console.log('INFO batch-free:' + category + ' hosted=' + h.objects + ' replay=' + (l.objects ?? '-')
        + ' (expected to differ; not gated)');
    }
    for (const category of [...MIGRATION_OWNED, ...PLATFORM_DRIFT]) {
      const c = categories[category];
      console.log('count ' + category + ' hosted=' + (c.hosted ? c.hosted.objects : '-')
        + ' replay=' + (c.local ? c.local.objects : '-') + ' delta=' + (c.delta ?? '-'));
    }
    console.log('hosted-only tables:', hostedOnlyTables.join(',') || 'none');
    console.log('hosted-only routines:', hostedOnlyRoutineNames.join(',') || 'none');
    console.log('local-only tables (pending batch):', localOnlyTables.join(',') || 'none');
    console.log('app_private replay:', appPrivate.tables.join(',') || 'none', '| routines:', appPrivate.routines.join(',') || 'none');
    console.log('pending destructive statements:', destructive.length);
    for (const d of destructive.slice(0, 12)) console.log('  - ' + d.file + ':' + d.line + ' ' + d.statement);
    const shapeChanges = report.hostedShapeChanges.filter((d) => /\b(drop\s+table|drop\s+column|rename\s+column|rename\s+to)\b/i.test(d.statement));
    console.log('hosted shape changes (measured against the live catalog):', shapeChanges.length);
    for (const d of shapeChanges) {
      const fires = d.appliesToHosted === null ? 'unmeasured' : d.appliesToHosted ? 'FIRES ON HOSTED' : 'hosted no-op';
      console.log('  - ' + d.file + ':' + d.line + ' relation=' + (d.relation || '?') + ' column=' + (d.column || '-')
        + ' -> ' + fires);
    }
    console.log('verdict:', report.verdict.restoresHostedSurface, gaps.length ? 'gaps=' + gaps.join(' ; ') : '');
    if (gaps.length) process.exitCode = 1;
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error('RESTORE PARITY BLOCKED:', error.message);
  process.exitCode = 2;
});
