#!/usr/bin/env node
/*
 * Real-Postgres replay + restore rehearsal (V14.1 item 01).
 *
 * PGlite proves SQL logic but not real-Postgres role/permission plumbing. This script starts the
 * disposable cluster from the sha-pinned portable PostgreSQL 17.12 binaries (no Docker, no WSL2,
 * loopback only, trust auth) and applies the repository migration chain in the SAME order that
 * scripts/db/test-restore-parity.cjs replays, then runs a physical `pg_dump --format=custom` and
 * `pg_restore` into a second database and compares the restored schema.
 *
 * It rehearses the pipeline against a repository-derived schema. It is NOT a hosted backup and it
 * carries no live rows: the only data present is the three-course catalogue scaffold the parity
 * harness also inserts. Restoring real user data still requires the hosted dump (P01).
 *
 * Usage: node scripts/db/replay-to-real-pg.cjs [--keep]
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const PG_BIN = process.env.BEUN_PG_BIN
  || path.join(root, 'artifacts', 'tools', 'postgresql-17.12-portable', 'verified-17.12-4', 'pgsql', 'bin');
const work = path.join(root, 'artifacts', 'tmp', 'pgrehearse');
const data = path.join(work, 'data');
const port = process.env.BEUN_PG_PORT || '55432';
const migrationDir = path.join(root, 'supabase', 'migrations');
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '../BEUN Academy Web/supabase/migrations');
const fixtureFile = path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql');

// Mirrors the constants in test-restore-parity.cjs; the parityCount assertion below fails loudly if
// the two ever drift apart.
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
const PARITY_BACKFILL = '20261213150000_hosted_only_parity_backfill.sql';

const bin = (name) => path.join(PG_BIN, process.platform === 'win32' ? name + '.exe' : name);

function run(exe, args, extraEnv) {
  // pg_ctl spawns a postmaster that inherits the child's stdio handles; with captured pipes spawnSync
  // then waits for a writer that only closes when the server exits. Start/stop must ignore stdio and
  // log to a file, which is also what -l expects.
  const control = exe === 'pg_ctl';
  const r = spawnSync(bin(exe), args, {
    encoding: control ? undefined : 'utf8',
    stdio: control ? 'ignore' : ['ignore', 'pipe', 'pipe'],
    timeout: control ? 120000 : undefined,
    env: { ...process.env, PGHOST: '127.0.0.1', PGPORT: port, PGUSER: 'postgres', ...(extraEnv || {}) },
    maxBuffer: 64 << 20,
  });
  return { status: r.status ?? 1, out: control ? '' : (r.stdout || '') + (r.stderr || '') };
}

function psql(db, args, extraEnv) {
  return run('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-d', db, ...args], extraEnv);
}

function step(label, fn) {
  const started = Date.now();
  const r = fn();
  const ms = ((Date.now() - started) / 1000).toFixed(1);
  if (r.status !== 0) {
    console.log('FAIL ' + label + ' (exit ' + r.status + ', ' + ms + 's)');
    console.log(r.out.split('\n').slice(-14).join('\n'));
    throw new Error('stage failed: ' + label);
  }
  console.log('PASS ' + label + ' (' + ms + 's)');
  return r;
}

function plan() {
  const all = fs.readdirSync(migrationDir).filter((n) => /\.sql$/.test(n));
  const early = all.filter((n) => /^00(?:1[2-9]|2\d|3[0-5])_.*\.sql$/.test(n)).sort();
  const late = all.filter((n) => /^00(?:3[7-9]|4\d|5\d|6\d)_.*\.sql$/.test(n)).sort();
  const timestamped = all.filter((n) => /^2026\d{10}_.*\.sql$/.test(n) && n !== PARITY_BACKFILL).sort();
  const shared = fs.readdirSync(sharedDir).filter((n) => /^\d{12}_.*\.sql$/.test(n)).sort();
  const units = [
    ['fixtures', [path.join(fixtureFile)]],
    ['shared-web-baseline', shared.map((n) => path.join(sharedDir, n))],
    ['early', early.map((n) => path.join(migrationDir, n))],
    ['parity-backfill', [path.join(migrationDir, PARITY_BACKFILL)]],
    ['named', NAMED_ORDER.map((n) => path.join(migrationDir, n))],
    ['pending-batch', late.map((n) => path.join(migrationDir, n))],
    ['timestamped', timestamped.map((n) => path.join(migrationDir, n))],
  ];
  return { units, parityCount: shared.length + early.length + 1 + NAMED_ORDER.length + late.length + timestamped.length };
}

function bootstrapSql() {
  // Same extraction the parity harness performs: the web baseline lacks these mobile-era objects.
  const bootstrap = fs.readFileSync(path.join(migrationDir, '0004_rls_grants_views_and_triggers.sql'), 'utf8');
  const parts = [];
  for (const fn of ['is_content_manager', 'guard_profile_role']) {
    parts.push('CREATE OR REPLACE FUNCTION public.' + fn + '(' + bootstrap.split('CREATE OR REPLACE FUNCTION public.' + fn + '(')[1].split('$$;')[0] + '$$;');
  }
  for (const [prefix, table] of [['0001', 'user_preferences'], ['0002', 'user_levels']]) {
    const file = fs.readdirSync(migrationDir).find((n) => n.startsWith(prefix + '_'));
    const decl = 'CREATE TABLE IF NOT EXISTS public.' + table + ' (';
    parts.push(decl + fs.readFileSync(path.join(migrationDir, file), 'utf8').split(decl)[1].split(';')[0] + ';');
  }
  parts.push(`INSERT INTO public.categories(id,slug,name) VALUES ('existing','existing','Existing catalogue') ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.courses(id,slug,category_id,title,published)
      SELECT id, id, 'existing', 'Rehearsal catalogue course', true
      FROM unnest(ARRAY['course-beun-cybersec-101','course-beun-linux-101','course-beun-network-101']) AS c(id)
      ON CONFLICT (id) DO NOTHING;`);
  return parts.join('\n');
}

function serverRunning() {
  const r = run('psql', ['-d', 'postgres', '-X', '-At', '-c', 'select 1']);
  return r.status === 0;
}

function main() {
  for (const exe of ['initdb', 'pg_ctl', 'psql', 'pg_dump', 'pg_restore', 'createdb']) {
    if (!fs.existsSync(bin(exe))) throw new Error('missing tool: ' + bin(exe));
  }
  fs.mkdirSync(work, { recursive: true });
  if (!serverRunning()) {
    if (!fs.existsSync(path.join(data, 'PG_VERSION'))) {
      step('initdb disposable cluster (trust auth, loopback)', () =>
        run('initdb', ['-D', data, '-A', 'trust', '-U', 'postgres', '--no-locale', '--encoding=UTF8']));
    }
    step('start isolated server on 127.0.0.1:' + port, () =>
      run('pg_ctl', ['-D', data, '-o', '-p ' + port + ' -c listen_addresses=127.0.0.1 -c fsync=off -c max_connections=30',
        '-l', path.join(work, 'pg.log'), '-w', 'start']));
  } else {
    console.log('INFO reusing the server already listening on 127.0.0.1:' + port);
  }

  step('drop previous rehearsal databases', () => {
    run('psql', ['-d', 'postgres', '-c', 'DROP DATABASE IF EXISTS beun_rehearse WITH (FORCE)']);
    run('psql', ['-d', 'postgres', '-c', 'DROP DATABASE IF EXISTS beun_restored WITH (FORCE)']);
    return run('createdb', ['beun_rehearse']);
  });

  const { units, parityCount } = plan();
  // Fixtures and the shared web baseline must precede the bootstrap: the extracted 0004 functions
  // reference auth.uid(), which only exists once the fixtures have created the auth stubs. Real
  // PostgreSQL rejects that at definition time; PGlite did not.
  for (const [label, files] of units.slice(0, 2)) {
    step(label + ' (' + files.length + ' files)', () => {
      for (const f of files) {
        const r = psql('beun_rehearse', ['-q', '-f', f]);
        if (r.status !== 0) return { status: r.status, out: path.basename(f) + '\n' + r.out };
      }
      return { status: 0, out: '' };
    });
  }
  step('bootstrap objects the web baseline lacks', () => {
    const f = path.join(work, 'bootstrap.sql');
    fs.writeFileSync(f, bootstrapSql());
    return psql('beun_rehearse', ['-f', f]);
  });
  let applied = units[1][1].length;
  for (const [label, files] of units.slice(2)) {
    step(label + ' (' + files.length + ' files)', () => {
      for (const f of files) {
        const r = psql('beun_rehearse', ['-q', '-f', f]);
        if (r.status !== 0) return { status: r.status, out: path.basename(f) + '\n' + r.out };
        applied += 1;
      }
      return { status: 0, out: '' };
    });
  }
  console.log('files applied: ' + applied + ' (parity harness expects ' + parityCount + ')');
  if (applied !== parityCount) throw new Error('replay plan drifted from test-restore-parity.cjs');

  const counts = (db) => {
    const q = (sql) => psql(db, ['-At', '-c', sql]).out.trim();
    return {
      tables: q("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')"),
      routines: q("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'"),
      policies: q("select count(*) from pg_policies where schemaname='public'"),
      tableGrants: q("select count(*) from information_schema.role_table_grants where table_schema='public'"),
      routineGrants: q("select count(*) from information_schema.role_routine_grants where routine_schema='public'"),
      triggers: q("select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal"),
      rlsEnabled: q("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relrowsecurity"),
    };
  };
  const before = counts('beun_rehearse');
  console.log('pre-dump inventory: ' + JSON.stringify(before));

  const dump = path.join(work, 'beun_rehearse.dump');
  step('pg_dump --format=custom (physical dump artifact)', () =>
    run('pg_dump', ['-d', 'beun_rehearse', '--format=custom', '--file', dump]));
  step('restore into a second database', () => {
    const created = run('createdb', ['beun_restored']);
    if (created.status !== 0) return created;
    return run('pg_restore', ['-d', 'beun_restored', '--no-owner', '--role=postgres', dump]);
  });
  const after = counts('beun_restored');
  console.log('post-restore inventory: ' + JSON.stringify(after));

  const schemaLines = (db) => run('pg_dump', ['-d', db, '--schema-only']).out
    .split('\n')
    // pg_dump wraps its output in per-run \restrict/\unrestrict guard tokens. They are random, carry no
    // schema meaning, and must never be echoed, so they are dropped before the diff.
    .filter((l) => !/^--|^$/.test(l) && !/Dumped by/.test(l) && !/^\\(un)?restrict /.test(l))
    .sort();
  const a = schemaLines('beun_rehearse');
  const b = schemaLines('beun_restored');
  // pg_dump emits objects in OID order, so a faithful restore can differ in line order but not in
  // line content. Comparing sorted line sets is the equality that actually means something here.
  const aSet = new Set(a);
  const bSet = new Set(b);
  const onlySource = [...aSet].filter((l) => !bSet.has(l));
  const onlyRestored = [...bSet].filter((l) => !aSet.has(l));
  const identical = a.length === b.length && onlySource.length === 0 && onlyRestored.length === 0;
  console.log('restored schema content equal to source: ' + identical
    + ' (source-only lines ' + onlySource.length + ', restored-only lines ' + onlyRestored.length + ')');
  for (const l of onlySource.slice(0, 6)) console.log('  source-only: ' + l.slice(0, 140));
  for (const l of onlyRestored.slice(0, 6)) console.log('  restored-only: ' + l.slice(0, 140));
  const mismatch = Object.entries(before).filter(([k]) => before[k] !== after[k]);
  console.log(mismatch.length ? 'inventory mismatches: ' + JSON.stringify(mismatch) : 'inventory mismatches: none');

  step('stop and remove the disposable cluster', () => {
    if (process.argv.includes('--keep')) return { status: 0, out: '' };
    const s = run('pg_ctl', ['-D', data, '-m', 'fast', 'stop']);
    if (s.status === 0) fs.rmSync(work, { recursive: true, force: true });
    return s;
  });
  if (process.argv.includes('--keep')) console.log('cluster kept at ' + data);

  if (!identical || mismatch.length) throw new Error('restore rehearsal is not faithful');
  console.log('REAL-PG REHEARSAL: PASS (replay + physical dump + pg_restore verified on PostgreSQL 17.12)');
}

try {
  main();
} catch (error) {
  console.error('REHEARSAL BLOCKED: ' + error.message);
  process.exitCode = 1;
}
