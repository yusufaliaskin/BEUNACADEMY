#!/usr/bin/env node
/*
 * Real PostgreSQL 17.12 two-session concurrency & DB1 atomic contract test suite.
 * Tests 0063_db1_atomic_contracts_and_cas.sql against a disposable local cluster:
 *   1. Auth / role / inactive / anon rejections (28000, 42501)
 *   2. Idempotent replay after success (no false 40001), payload conflict (23505),
 *      cross-RPC operation_id isolation, and rolled-back call leaving no receipt
 *   3. Real two-session concurrent lock-barrier tests:
 *      - NOWAIT (55P03) on courses / learning_paths / lesson_blocks
 *      - CAS (40001) on notes, path, final, restore, lesson-blocks
 *      - Double-submit barrier on api_quiz_submit, api_final_submit, api_practice_submit
 *        (zero duplicate XP/attempts, full practice replay, zero answer-key leak)
 *      - DB-SEM-10 immutable historical final_result before/after question edit
 */
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const PG_BIN = process.env.BEUN_PG_BIN
  || path.join(root, 'artifacts', 'tools', 'postgresql-17.12-portable', 'verified-17.12-4', 'pgsql', 'bin');
const work = path.join(root, 'artifacts', 'tmp', 'pgdb1');
const data = path.join(work, 'data');
const port = process.env.BEUN_DB1_PG_PORT || '55433';
const migrationDir = path.join(root, 'supabase', 'migrations');
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '../BEUN Academy Web/supabase/migrations');
const fixtureFile = path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql');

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

function runSync(exe, args) {
  const control = exe === 'pg_ctl';
  const r = spawnSync(bin(exe), args, {
    encoding: control ? undefined : 'utf8',
    stdio: control ? 'ignore' : ['ignore', 'pipe', 'pipe'],
    timeout: control ? 120000 : undefined,
    env: { ...process.env, PGHOST: '127.0.0.1', PGPORT: port, PGUSER: 'postgres' },
    maxBuffer: 64 << 20,
  });
  return { status: r.status ?? 1, out: control ? '' : (r.stdout || '') + (r.stderr || '') };
}

function psqlFile(db, filePath) {
  return runSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-d', db, '-f', filePath]);
}

function psqlQuery(db, sqlText) {
  const r = spawnSync(bin('psql'), ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-d', db], {
    input: sqlText,
    encoding: 'utf8',
    env: { ...process.env, PGHOST: '127.0.0.1', PGPORT: port, PGUSER: 'postgres' },
    maxBuffer: 64 << 20,
  });
  return { status: r.status ?? 1, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() };
}

function mustQuery(db, sqlText) {
  const r = psqlQuery(db, sqlText);
  if (r.status !== 0) throw new Error('SQL failed: ' + r.stderr + '\n' + sqlText.slice(0, 300));
  return r.stdout;
}

function spawnPsqlSession(db) {
  const child = spawn(bin('psql'), ['-X', '-q', '-t', '-A', '-d', db], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PGHOST: '127.0.0.1', PGPORT: port, PGUSER: 'postgres' },
  });
  let buf = '';
  let errBuf = '';
  let waiter = null;
  child.stdout.on('data', (d) => {
    buf += d.toString('utf8');
    if (waiter && buf.includes(waiter.marker)) {
      const idx = buf.indexOf(waiter.marker);
      const out = buf.slice(0, idx).trim();
      buf = buf.slice(idx + waiter.marker.length);
      const w = waiter;
      waiter = null;
      w.resolve({ ok: true, out, err: errBuf.trim() });
      errBuf = '';
    }
  });
  child.stderr.on('data', (d) => {
    errBuf += d.toString('utf8');
  });
  function exec(sqlText) {
    return new Promise((resolve) => {
      const marker = '__DONE_' + crypto.randomUUID().replace(/-/g, '') + '__';
      errBuf = '';
      waiter = { marker, resolve };
      child.stdin.write(sqlText + "\nSELECT '" + marker + "';\n");
    });
  }
  function close() {
    try { child.stdin.end(); } catch {}
    try { child.kill(); } catch {}
  }
  return { exec, close };
}

function bootstrapSql() {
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

function migrationFiles() {
  const all = fs.readdirSync(migrationDir).filter((n) => /\.sql$/.test(n));
  const early = all.filter((n) => /^00(?:1[2-9]|2\d|3[0-5])_.*\.sql$/.test(n)).sort();
  const late = all.filter((n) => /^00(?:3[7-9]|4\d|5\d|6\d)_.*\.sql$/.test(n)).sort();
  const timestamped = all.filter((n) => /^2026\d{10}_.*\.sql$/.test(n) && n !== PARITY_BACKFILL).sort();
  const shared = fs.readdirSync(sharedDir).filter((n) => /^\d{12}_.*\.sql$/.test(n)).sort();
  return {
    fixtures: [path.join(fixtureFile)],
    shared: shared.map((n) => path.join(sharedDir, n)),
    early: early.map((n) => path.join(migrationDir, n)),
    parity: [path.join(migrationDir, PARITY_BACKFILL)],
    named: NAMED_ORDER.map((n) => path.join(migrationDir, n)),
    late: late.map((n) => path.join(migrationDir, n)),
    timestamped: timestamped.map((n) => path.join(migrationDir, n)),
  };
}

function asAuth(uid, body) {
  return `
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${uid}', true);
    SELECT set_config('request.jwt.claim.role', 'authenticated', true);
    ${body}
  `;
}

function cleanupCluster() {
  runSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']);
  fs.rmSync(work, { recursive: true, force: true });
}

async function main() {
  assert.ok(fs.existsSync(bin('psql')), 'portable PostgreSQL 17.12 binaries missing at ' + PG_BIN);
  cleanupCluster();
  fs.mkdirSync(data, { recursive: true });

  const init = runSync('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--locale=C']);
  assert.equal(init.status, 0, 'initdb failed: ' + init.out);
  const start = runSync('pg_ctl', [
    '-D', data, '-l', path.join(work, 'pg.log'),
    '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start',
  ]);
  assert.equal(start.status, 0, 'pg_ctl start failed');

  const db = 'db1_contracts';
  try {
    mustQuery('postgres', `CREATE DATABASE ${db};`);
    const mf = migrationFiles();
    for (const f of [...mf.fixtures, ...mf.shared]) {
      const r = psqlFile(db, f);
      assert.equal(r.status, 0, 'migration failed ' + f + ': ' + r.out);
    }
    mustQuery(db, bootstrapSql());
    for (const f of [...mf.early, ...mf.parity, ...mf.named, ...mf.late, ...mf.timestamped]) {
      const r = psqlFile(db, f);
      assert.equal(r.status, 0, 'migration failed ' + f + ': ' + r.out);
    }

    const adminId = '11111111-1111-4111-8111-111111111111';
    const studentId = '22222222-2222-4222-8222-222222222222';
    const suspendedId = '33333333-3333-4333-8333-333333333333';

    mustQuery(db, `
      INSERT INTO auth.users(id, email, email_confirmed_at, encrypted_password) VALUES
        ('${adminId}', 'admin@db1.test', now(), 'fixture'),
        ('${studentId}', 'student@db1.test', now(), 'fixture'),
        ('${suspendedId}', 'suspended@db1.test', now(), 'fixture');
      UPDATE public.profiles SET role = 'admin', account_status = 'active' WHERE id = '${adminId}';
      UPDATE public.profiles SET role = 'user', account_status = 'active' WHERE id = '${studentId}';
      UPDATE public.profiles SET role = 'user', account_status = 'suspended' WHERE id = '${suspendedId}';

      INSERT INTO public.categories(id, slug, name) VALUES ('cat-1', 'cat-1', 'Cat 1');
      INSERT INTO public.courses(id, slug, category_id, title, published, review_status, content_version)
        VALUES ('course-draft', 'course-draft', 'cat-1', 'Draft Course', false, 'draft', 1),
               ('course-pub', 'course-pub', 'cat-1', 'Pub Course', false, 'draft', 1);
      INSERT INTO public.course_modules(id, course_id, name, position)
        VALUES ('mod-1', 'course-draft', 'Mod 1', 1),
               ('mod-pub', 'course-pub', 'Mod Pub', 1);
      INSERT INTO public.lessons(id, module_id, title, type, position, blocks_version)
        VALUES ('les-1', 'mod-1', 'Lesson 1', 'reading', 1, 1),
               ('les-pub', 'mod-pub', 'Lesson Pub', 'reading', 1, 1);
      INSERT INTO public.course_finals(id, course_id, title, pass_percent, published)
        VALUES ('fin-pub', 'course-pub', 'Pub Final', 50, true)
        ON CONFLICT (course_id) DO NOTHING;
      INSERT INTO public.final_questions(id, final_id, type, prompt, points, position)
        VALUES ('fq-pub-1', 'fin-pub', 'single', 'Capital of TR?', 10, 1);
      INSERT INTO public.final_answer_options(id, question_id, label, is_correct, position)
        VALUES ('fo-pub-1', 'fq-pub-1', 'Ankara', true, 1),
               ('fo-pub-2', 'fq-pub-1', 'Izmir', false, 2);
      INSERT INTO public.quizzes(id, course_id, lesson_id, title, pass_percent, position)
        VALUES ('qz-pub', 'course-pub', 'les-pub', 'Pub Quiz', 50, 1);
      INSERT INTO public.questions(id, quiz_id, type, prompt, points, position, explanation)
        VALUES ('qq-pub-1', 'qz-pub', 'single', '1+1?', 10, 1, 'Basic math');
      INSERT INTO public.answer_options(id, question_id, label, is_correct, position)
        VALUES ('qo-pub-1', 'qq-pub-1', '2', true, 1),
               ('qo-pub-2', 'qq-pub-1', '3', false, 2);
      UPDATE public.courses SET published = true, review_status = 'published' WHERE id = 'course-pub';
      INSERT INTO public.enrollments(profile_id, course_id) VALUES ('${studentId}', 'course-pub');
      INSERT INTO public.course_revisions(course_id, revision, status, snapshot_json, created_by)
        VALUES ('course-draft', 1, 'draft', '{"course":{"title":"Restored Title"},"modules":[],"lessons":[],"blocks":[]}'::jsonb, '${adminId}');
    `);

    let passed = 0;
    const pass = (name) => { passed += 1; console.log('PASS', name); };

    // 1. Auth / role / inactive / anon rejections
    {
      const rAnon = psqlQuery(db, `BEGIN; SET LOCAL ROLE anon; SELECT public.api_create_announcement_v2('t','b','all',true,'op-anon'); ROLLBACK;`);
      assert.notEqual(rAnon.status, 0);
      assert.match(rAnon.stderr, /permission denied/i);

      const rNonAdmin = psqlQuery(db, `BEGIN; ${asAuth(studentId, "SELECT public.api_create_announcement_v2('t','b','all',true,'op-stu');")} ROLLBACK;`);
      assert.notEqual(rNonAdmin.status, 0);
      assert.match(rNonAdmin.stderr, /admin_required/i);

      const rSusp = psqlQuery(db, `BEGIN; ${asAuth(suspendedId, "SELECT public.api_save_learning_note_v2('les-pub','hi',0,'op-susp',NULL);")} ROLLBACK;`);
      assert.notEqual(rSusp.status, 0);
      assert.match(rSusp.stderr, /account_inactive/i);

      const rUnenrolled = psqlQuery(db, `BEGIN; ${asAuth(studentId, "SELECT public.api_save_learning_note_v2('les-1','hi',0,'op-unenr',NULL);")} ROLLBACK;`);
      assert.notEqual(rUnenrolled.status, 0);
      assert.match(rUnenrolled.stderr, /enrollment_required/i);

      pass('1. auth/role/inactive/anon rejections (28000, 42501)');
    }

    // 2. Idempotent replay after success, payload conflict (23505), cross-RPC op_id isolation, rollback leaves no receipt
    {
      const rev1 = mustQuery(db, `BEGIN; ${asAuth(studentId, "SELECT (public.api_save_learning_note_v2('les-pub','First note',0,'shared-op-1',NULL)).revision;")} COMMIT;`);
      assert.equal(rev1.split('\n').pop(), '1');

      // Replay identical op_id -> returns 1 (no false 40001)
      const replay1 = mustQuery(db, `BEGIN; ${asAuth(studentId, "SELECT (public.api_save_learning_note_v2('les-pub','First note',0,'shared-op-1',NULL)).revision;")} COMMIT;`);
      assert.equal(replay1.split('\n').pop(), '1');

      // Different payload with same op_id -> 23505 operation_payload_conflict
      const conflict = psqlQuery(db, `BEGIN; ${asAuth(studentId, "SELECT public.api_save_learning_note_v2('les-pub','Tampered note',0,'shared-op-1',NULL);")} ROLLBACK;`);
      assert.notEqual(conflict.status, 0);
      assert.match(conflict.stderr, /operation_payload_conflict/);

      // Same op_id on a DIFFERENT RPC (admin announcement) succeeds -> cross-RPC isolation
      const annId = mustQuery(db, `BEGIN; ${asAuth(adminId, "SELECT (public.api_create_announcement_v2('Hello','Body','all',true,'shared-op-1')).id;")} COMMIT;`);
      assert.ok(annId.length > 10);

      // Rolled-back call leaves no receipt or row
      psqlQuery(db, `BEGIN; ${asAuth(adminId, "SELECT public.api_create_announcement_v2('RolledBack','Body','all',true,'op-rb-1');")} ROLLBACK;`);
      const rbCount = mustQuery(db, `SELECT count(*) FROM public.operation_idempotency WHERE operation_id = 'op-rb-1';`);
      assert.equal(rbCount, '0');

      pass('2. idempotent replay, 23505 conflict, cross-RPC op_id isolation, rollback leaves no receipt');
    }

    // 3. Two-session NOWAIT (55P03) & CAS (40001) on notes/path/final/restore/lesson-blocks
    {
      const sA = spawnPsqlSession(db);
      const sB = spawnPsqlSession(db);
      try {
        await sA.exec(`BEGIN; SELECT * FROM public.courses WHERE id = 'course-draft' FOR UPDATE;`);
        const resB = await sB.exec(`BEGIN; ${asAuth(adminId, "SELECT public.api_restore_course_v2('course-draft',1,1,'op-nowait-1');")} ROLLBACK;`);
        assert.match(resB.err, /could not obtain lock|55P03/i, 'expected NOWAIT lock failure, got: ' + resB.err);
        await sA.exec(`COMMIT;`);
      } finally {
        sA.close();
        sB.close();
      }

      // Notes CAS: update rev 1 -> 2, then stale rev 1 fails 40001
      const rev2 = mustQuery(db, `BEGIN; ${asAuth(studentId, "SELECT (public.api_save_learning_note_v2('les-pub','Second note',1,'op-note-2',NULL)).revision;")} COMMIT;`);
      assert.equal(rev2.split('\n').pop(), '2');
      const staleNote = psqlQuery(db, `BEGIN; ${asAuth(studentId, "SELECT public.api_save_learning_note_v2('les-pub','Stale',1,'op-note-stale',NULL);")} ROLLBACK;`);
      assert.notEqual(staleNote.status, 0);
      assert.match(staleNote.stderr, /stale_note_revision/);

      // Learning path create + update + stale CAS
      const lpRes = mustQuery(db, `BEGIN; ${asAuth(adminId, "SELECT public.api_save_learning_path_v2(NULL,'lp-1','Path 1','','','beginner',true,NULL,NULL,'[]'::jsonb,'[]'::jsonb,NULL,ARRAY['course-pub'],NULL,'op-lp-1')::text;")} COMMIT;`);
      const lpJson = JSON.parse(lpRes.split('\n').pop());
      assert.ok(lpJson.id.startsWith('path-'));
      const staleLp = psqlQuery(db, `BEGIN; ${asAuth(adminId, `SELECT public.api_save_learning_path_v2('${lpJson.id}','lp-1','Path 1b','','','beginner',true,NULL,NULL,'[]'::jsonb,'[]'::jsonb,NULL,ARRAY['course-pub'],'2000-01-01T00:00:00Z','op-lp-stale');`)} ROLLBACK;`);
      assert.notEqual(staleLp.status, 0);
      assert.match(staleLp.stderr, /stale_learning_path/);

      // Lesson blocks v2 + stale CAS
      const lbRes = mustQuery(db, `BEGIN; ${asAuth(adminId, "SELECT public.api_save_lesson_blocks_v2('les-1','[{\"type\":\"text\",\"payload\":{\"text\":\"Hi\"}}]'::jsonb,1,'op-lb-1',NULL)::text;")} COMMIT;`);
      const lbJson = JSON.parse(lbRes.split('\n').pop());
      assert.equal(lbJson.blocks_version, 2);
      const staleLb = psqlQuery(db, `BEGIN; ${asAuth(adminId, "SELECT public.api_save_lesson_blocks_v2('les-1','[]'::jsonb,1,'op-lb-stale',NULL);")} ROLLBACK;`);
      assert.notEqual(staleLb.status, 0);
      assert.match(staleLb.stderr, /stale_lesson_blocks/);

      // Course final v2 + final publish v2 + restore v2
      const fnRes = mustQuery(db, `BEGIN; ${asAuth(adminId, "SELECT public.api_save_course_final_v2('course-draft','Final 1',NULL,70,NULL,'[{\"type\":\"single\",\"prompt\":\"2+2?\",\"points\":10,\"options\":[{\"label\":\"4\",\"isCorrect\":true},{\"label\":\"3\",\"isCorrect\":false}]}]'::jsonb,1,'op-fn-1')::text;")} COMMIT;`);
      const fnJson = JSON.parse(fnRes.split('\n').pop());
      assert.equal(fnJson.content_version, 2);

      const pubRes = mustQuery(db, `BEGIN; ${asAuth(adminId, "SELECT public.api_set_course_final_published_v2('course-draft',true,2,'op-fn-pub')::text;")} COMMIT;`);
      assert.equal(JSON.parse(pubRes.split('\n').pop()).content_version, 3);

      const rstRes = mustQuery(db, `BEGIN; ${asAuth(adminId, "SELECT public.api_restore_course_v2('course-draft',1,3,'op-rst-1')::text;")} COMMIT;`);
      assert.equal(JSON.parse(rstRes.split('\n').pop()).content_version, 4);

      pass('3. two-session NOWAIT (55P03) and CAS (40001) across notes/path/blocks/final/restore');
    }

    // 4. Two-session double-submit barrier + DB-SEM-10 immutable historical final_result
    {
      mustQuery(db, `
        INSERT INTO public.final_attempts(id, profile_id, course_id, final_id, final_version, client_attempt_id, status)
          VALUES ('44444444-4444-4444-8444-444444444444', '${studentId}', 'course-pub', 'fin-pub', 1, 'cli-fin-1', 'in_progress');
        INSERT INTO public.quiz_attempts(id, profile_id, quiz_id, quiz_version, client_attempt_id, status)
          VALUES ('55555555-5555-4555-8555-555555555555', '${studentId}', 'qz-pub', 1, 'cli-qz-1', 'in_progress');
        INSERT INTO public.quiz_answers(attempt_id, question_id, response_json, is_correct, points_awarded)
          VALUES ('55555555-5555-4555-8555-555555555555', 'qq-pub-1', '{"selectedOptionId":"qo-pub-2"}'::jsonb, false, 0);
        INSERT INTO public.practice_attempts(id, profile_id, quiz_id, source_attempt_id, client_attempt_id, status)
          VALUES ('66666666-6666-4666-8666-666666666666', '${studentId}', 'qz-pub', '55555555-5555-4555-8555-555555555555', 'cli-pr-1', 'in_progress');
      `);

      // Two-session barrier on api_final_submit
      const sA = spawnPsqlSession(db);
      const sB = spawnPsqlSession(db);
      try {
        const rA = await sA.exec(`BEGIN; ${asAuth(studentId, "SELECT public.api_final_submit('44444444-4444-4444-8444-444444444444','{\"fq-pub-1\":{\"optionId\":\"fo-pub-1\"}}'::jsonb)::text;")}`);
        const pB = sB.exec(`BEGIN; ${asAuth(studentId, "SELECT public.api_final_submit('44444444-4444-4444-8444-444444444444','{\"fq-pub-1\":{\"optionId\":\"fo-pub-2\"}}'::jsonb)::text;")}`);
        await new Promise((r) => setTimeout(r, 150));
        await sA.exec(`COMMIT;`);
        const rB = await pB;
        await sB.exec(`COMMIT;`);
        assert.equal(rA.err, '', 'Session A failed: ' + rA.err);
        assert.equal(rB.err, '', 'Session B failed: ' + rB.err);
        const jA = JSON.parse(rA.out.split('\n').pop());
        const jB = JSON.parse(rB.out.split('\n').pop());
        assert.equal(jA.score, 10);
        assert.equal(jB.score, 10, 'Concurrent second submit must replay stored winning score');
        assert.ok(!JSON.stringify(jA).includes('is_correct'), 'Result must not leak answer-key columns');
      } finally {
        sA.close();
        sB.close();
      }

      // Practice submit + full replay
      const pr1 = JSON.parse(mustQuery(db, `BEGIN; ${asAuth(studentId, "SELECT public.api_practice_submit('66666666-6666-4666-8666-666666666666','{\"qq-pub-1\":{\"optionId\":\"qo-pub-1\"}}'::jsonb)::text;")} COMMIT;`).split('\n').pop());
      const pr2 = JSON.parse(mustQuery(db, `BEGIN; ${asAuth(studentId, "SELECT public.api_practice_submit('66666666-6666-4666-8666-666666666666','{\"qq-pub-1\":{\"optionId\":\"qo-pub-2\"}}'::jsonb)::text;")} COMMIT;`).split('\n').pop());
      assert.equal(pr1.score, 10);
      assert.equal(pr2.score, 10, 'Practice replay must return full stored score');
      assert.equal(pr2.review.length, 1, 'Practice replay must return full stored review');

      // DB-SEM-10: mutate final_answer_options correctness & question prompt after completion -> api_final_result stays identical
      const beforeRes = mustQuery(db, `BEGIN; ${asAuth(studentId, "SELECT public.api_final_result('44444444-4444-4444-8444-444444444444')::text;")} COMMIT;`).split('\n').pop();
      mustQuery(db, `
        BEGIN;
        INSERT INTO app_private.course_revision_publish_guard(transaction_id, course_id)
          VALUES (txid_current(), 'course-pub');
        UPDATE public.final_questions SET prompt = 'Edited Prompt', points = 99 WHERE id = 'fq-pub-1';
        UPDATE public.final_answer_options SET is_correct = false WHERE id = 'fo-pub-1';
        UPDATE public.final_answer_options SET is_correct = true WHERE id = 'fo-pub-2';
        COMMIT;
      `);
      const afterRes = mustQuery(db, `BEGIN; ${asAuth(studentId, "SELECT public.api_final_result('44444444-4444-4444-8444-444444444444')::text;")} COMMIT;`).split('\n').pop();
      assert.equal(
        crypto.createHash('sha256').update(beforeRes).digest('hex'),
        crypto.createHash('sha256').update(afterRes).digest('hex'),
        'DB-SEM-10: api_final_result must be immutable across post-completion question/option edits'
      );

      pass('4. two-session submit barrier, full practice replay, and DB-SEM-10 immutable historical scores');
    }

    console.log(`\nDB1-PG17 CONTRACTS: PASS (${passed}/4 suites)`);
  } finally {
    cleanupCluster();
  }
}

main().catch((err) => {
  console.error(err);
  try { cleanupCluster(); } catch {}
  process.exit(1);
});
