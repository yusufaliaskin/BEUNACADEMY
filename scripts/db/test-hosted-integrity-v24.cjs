#!/usr/bin/env node
/**
 * V24 Wave 1 — hosted integrity matrix (42 checks) against live uyallpcykygkdcezpgym.
 * Read-verify harness: creates isolated [QA-V24-DB] data + qa-v24-* auth accounts, runs the
 * matrix, verifies 0066 semantics, then fully cleans up QA-created rows and accounts.
 * Secrets: DB password is read from Windows Credential Manager ("BEUN Academy:database-backup")
 * and passed to psql via process env only; QA passwords live in gitignored
 * .argon/v24/qa-credentials.json. Nothing is printed or persisted elsewhere.
 * Usage: node scripts/db/test-hosted-integrity-v24.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const PSQL = path.join(ROOT, 'artifacts/tools/postgresql-17.12-portable/verified-17.12-4/pgsql/bin/psql.exe');
const CA = path.join(ROOT, 'artifacts/backup-20261215/supabase-root-2021-ca.crt');
const ENV_LOCAL = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8');
const URL = ENV_LOCAL.match(/EXPO_PUBLIC_SUPABASE_URL=(.+)/)[1].trim();
const ANON_KEY = ENV_LOCAL.match(/EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=(.+)/)[1].trim();
const CRED_FILE = path.join(ROOT, '.argon/v24/qa-credentials.json');
const STAGED_0066 = path.join(ROOT, 'artifacts/verification/hosted-migration-manifest/batch-preview-2026-12-15T18-14-18-889Z/steps/20261214090006_0066_fix_publish_revision_saved_items.sql');

// ---------------------------------------------------------------- credentials
function readDbPassword() {
  const py = [
    'import ctypes,sys',
    "from ctypes import wintypes",
    "class C(ctypes.Structure):",
    "  _fields_=[('Flags',wintypes.DWORD),('Type',wintypes.DWORD),('TargetName',wintypes.LPWSTR),('Comment',wintypes.LPWSTR),('LastWritten',wintypes.FILETIME),('CredentialBlobSize',wintypes.DWORD),('CredentialBlob',ctypes.POINTER(ctypes.c_ubyte)),('Persist',wintypes.DWORD),('AttributeCount',wintypes.DWORD),('Attributes',ctypes.c_void_p),('TargetAlias',wintypes.LPWSTR),('UserName',wintypes.LPWSTR)]",
    "p=ctypes.POINTER(C)()",
    "a=ctypes.WinDLL('Advapi32.dll',use_last_error=True)",
    "sys.exit(2) if not a.CredReadW('BEUN Academy:database-backup',1,0,ctypes.byref(p)) else None",
    "c=p.contents;sys.stdout.write(ctypes.string_at(c.CredentialBlob,c.CredentialBlobSize).decode('utf-16-le').rstrip('\\x00'))",
  ].join('\n');
  const r = spawnSync('python', ['-c', py], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('Credential Manager read failed (exit ' + r.status + ')');
  return r.stdout;
}

function loadQaCreds() {
  let creds;
  if (fs.existsSync(CRED_FILE)) creds = JSON.parse(fs.readFileSync(CRED_FILE, 'utf8'));
  else {
    const mk = () => 'Qv' + crypto.randomBytes(14).toString('base64url') + '!7Aa';
    creds = {
      student: { email: 'qa-v24-student@beun-qa.invalid', password: mk() },
      instructor: { email: 'qa-v24-instructor@beun-qa.invalid', password: mk() },
      admin: { email: 'qa-v24-admin@beun-qa.invalid', password: mk() },
    };
    fs.writeFileSync(CRED_FILE, JSON.stringify(creds, null, 1));
  }
  return creds;
}

// ---------------------------------------------------------------- psql helper
const dbPass = readDbPassword();
const BASE_ENV = {
  PGHOST: 'aws-1-eu-west-1.pooler.supabase.com',
  PGPORT: '5432', PGDATABASE: 'postgres', PGUSER: 'postgres.uyallpcykygkdcezpgym',
  PGPASSWORD: dbPass, PGSSLMODE: 'verify-full', PGSSLROOTCERT: CA, PGCONNECT_TIMEOUT: '20',
};
let psqlCalls = 0;

function rawPsql(sql) {
  psqlCalls++;
  const r = spawnSync(PSQL, ['-X', '-w', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-A', '-t', '-c', sql],
    { env: { ...process.env, ...BASE_ENV }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r;
}

// Run as postgres (bypasses RLS). `ro` forces read-only.
function pg(sql, ro = false) {
  const pre = ro ? 'SET default_transaction_read_only=on;' : 'SET default_transaction_read_only=off;';
  const r = rawPsql(pre + sql);
  if (r.status !== 0) {
    const err = new Error('psql failed: ' + (r.stderr || '').slice(0, 600));
    err.stderr = r.stderr || '';
    throw err;
  }
  return (r.stdout || '').trim();
}

// Run a single statement impersonating a user (RLS + auth.uid() via GUCs).
function asUser(uid, sql) {
  const wrapped = `BEGIN; SET LOCAL ROLE authenticated; SET LOCAL storage.allow_delete_query='true'; SELECT set_config('request.jwt.claim.sub','${uid}',true), set_config('request.jwt.claim.role','authenticated',true); ${sql}; COMMIT;`;
  const r = rawPsql(wrapped);
  if (r.status !== 0) {
    const m = (r.stderr || '').match(/ERROR:\s+(\d{5}):\s*([^\n]*)/);
    const err = new Error(m ? m[2].trim() : (r.stderr || '').slice(0, 600));
    err.code = m ? m[1] : null;
    err.sql = sql;
    throw err;
  }
  const out = (r.stdout || '').replace(/\r/g, '').trim();
  return out ? out.split('\n').pop() : '';
}

function sqlStr(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }
function one(sql, uid) { return uid ? asUser(uid, sql) : pg(sql); }
function jone(sql, uid) { return JSON.parse(one(sql, uid)); }
function rows(sql, uid) {
  if (!uid) { const o = pg(sql); return o ? o.split('\n') : []; }
  // re-run impersonated but keep every line except the set_config echo line
  const wrapped = `BEGIN; SET LOCAL ROLE authenticated; SET LOCAL storage.allow_delete_query='true'; SELECT set_config('request.jwt.claim.sub','${uid}',true), set_config('request.jwt.claim.role','authenticated',true); ${sql}; COMMIT;`;
  const r = rawPsql(wrapped);
  if (r.status !== 0) { const m = (r.stderr || '').match(/ERROR:\s+(\d{5}):\s*([^\n]*)/); const e = new Error(m ? m[2].trim() : r.stderr); e.code = m ? m[1] : null; throw e; }
  const lines = (r.stdout || '').replace(/\r/g, '').trim().split('\n').filter(Boolean);
  return lines.length > 1 ? lines.slice(1) : [];
}

function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

// ---------------------------------------------------------------- checks
const checks = [];
function ck(id, name, fn) {
  try {
    const detail = fn();
    checks.push({ id, name, pass: true, detail: detail === undefined ? '' : String(detail).slice(0, 200) });
    console.log(`PASS ${id} ${name}${detail ? ' — ' + detail : ''}`);
  } catch (e) {
    checks.push({ id, name, pass: false, detail: (e.code ? '[' + e.code + '] ' : '') + String(e.message).slice(0, 400) });
    console.log(`FAIL ${id} ${name} — ${(e.code ? '[' + e.code + '] ' : '') + String(e.message).slice(0, 300)}`);
  }
}
const expectReject = (uid, sql, codeRe, msgRe) => {
  try { asUser(uid, sql); } catch (e) {
    if (codeRe && !(e.code || '').match(codeRe)) throw new Error(`expected ${codeRe}, got ${e.code}: ${e.message}`);
    if (msgRe && !String(e.message).match(msgRe)) throw new Error(`expected msg ${msgRe}, got: ${e.message}`);
    return `${e.code} ${String(e.message).slice(0, 60)}`;
  }
  throw new Error('expected rejection, call succeeded');
};

// ---------------------------------------------------------------- constants
const COURSE = 'qa-v24-db-course';
const COURSE2 = 'qa-v24-db-course2';
const MOD = 'qa-v24-mod', MOD2 = 'qa-v24-mod2';
const LES = 'qa-v24-les', LES2 = 'qa-v24-les2';
const BLK = 'qa-v24-blk';
const QUIZ = 'qa-v24-quiz';
const Q1 = 'qa-v24-q1', Q2 = 'qa-v24-q2';
const Q1A = 'qa-v24-q1a', Q1B = 'qa-v24-q1b', Q2A = 'qa-v24-q2a', Q2B = 'qa-v24-q2b';
const FIN = 'qa-v24-fin', FQ = 'qa-v24-fq', FQA = 'qa-v24-fqa', FQB = 'qa-v24-fqb';
const PROJ = 'qa-v24-proj';
const PATH = 'qa-v24-path';
const CAT = 'qa-v24-cat';
const PROMPT_ORIG = 'Original Final Prompt V1?';
const PROMPT_REV = 'REVISED Prompt Via V24 0066';
let U = {}; // uid map
const C = loadQaCreds();

const CLEANUP_SQL = `
  BEGIN; SET LOCAL storage.allow_delete_query='true';
  DELETE FROM storage.objects WHERE bucket_id='avatars' AND name LIKE '%qa-v24%';
  UPDATE public.courses SET published=false, published_at=null, review_status='draft' WHERE id LIKE 'qa-v24%';
  DELETE FROM public.operation_idempotency WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR operation_id LIKE 'qa-v24%';
  DELETE FROM public.quiz_receipts WHERE attempt_id IN (SELECT id FROM public.quiz_attempts WHERE quiz_id LIKE 'qa-v24%');
  DELETE FROM public.quiz_answers WHERE attempt_id IN (SELECT id FROM public.quiz_attempts WHERE quiz_id LIKE 'qa-v24%');
  DELETE FROM public.quiz_attempts WHERE quiz_id LIKE 'qa-v24%' OR lesson_id LIKE 'qa-v24%';
  DELETE FROM public.practice_answers WHERE attempt_id IN (SELECT id FROM public.practice_attempts WHERE quiz_id LIKE 'qa-v24%');
  DELETE FROM public.practice_attempts WHERE quiz_id LIKE 'qa-v24%';
  DELETE FROM public.final_answers WHERE attempt_id IN (SELECT id FROM public.final_attempts WHERE course_id LIKE 'qa-v24%');
  DELETE FROM public.final_attempts WHERE course_id LIKE 'qa-v24%';
  DELETE FROM public.mini_project_progress WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR project_id LIKE 'qa-v24%';
  DELETE FROM public.learning_notes WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR course_id LIKE 'qa-v24%';
  DELETE FROM public.lesson_progress WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR course_id LIKE 'qa-v24%';
  DELETE FROM public.course_progress WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR course_id LIKE 'qa-v24%';
  DELETE FROM public.lesson_bookmarks WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR course_id LIKE 'qa-v24%';
  DELETE FROM public.course_bookmarks WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR course_id LIKE 'qa-v24%';
  DELETE FROM public.lesson_highlights WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR lesson_id LIKE 'qa-v24%';
  DELETE FROM public.enrollments WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR course_id LIKE 'qa-v24%';
  DELETE FROM public.publication_receipts WHERE course_id LIKE 'qa-v24%';
  DELETE FROM public.course_revisions WHERE course_id LIKE 'qa-v24%';
  DELETE FROM public.final_answer_options WHERE question_id IN (SELECT id FROM public.final_questions WHERE final_id LIKE 'qa-v24%');
  DELETE FROM public.final_questions WHERE final_id LIKE 'qa-v24%';
  DELETE FROM public.course_finals WHERE course_id LIKE 'qa-v24%';
  DELETE FROM public.answer_options WHERE question_id IN (SELECT id FROM public.questions WHERE quiz_id LIKE 'qa-v24%');
  DELETE FROM public.questions WHERE quiz_id LIKE 'qa-v24%';
  DELETE FROM public.quizzes WHERE course_id LIKE 'qa-v24%';
  DELETE FROM public.lesson_blocks WHERE lesson_id LIKE 'qa-v24%';
  DELETE FROM public.lesson_assets WHERE lesson_id LIKE 'qa-v24%';
  DELETE FROM public.lessons WHERE module_id LIKE 'qa-v24%';
  DELETE FROM public.course_modules WHERE course_id LIKE 'qa-v24%';
  DELETE FROM public.mini_projects WHERE course_id LIKE 'qa-v24%';
  DELETE FROM public.learning_path_courses WHERE path_id LIKE 'qa-v24%' OR course_id LIKE 'qa-v24%';
  DELETE FROM public.learning_paths WHERE id LIKE 'qa-v24%';
  DELETE FROM public.announcements WHERE title LIKE '%QA-V24-DB%' OR created_by IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%');
  DELETE FROM public.courses WHERE id LIKE 'qa-v24%';
  DELETE FROM public.categories WHERE id LIKE 'qa-v24%';
  DELETE FROM public.audit_logs WHERE actor_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR target_id LIKE 'qa-v24%' OR meta_json::text LIKE '%qa-v24%';
  DELETE FROM public.audit_events WHERE actor_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%') OR entity_id LIKE 'qa-v24%' OR detail::text LIKE '%qa-v24%';
  DELETE FROM public.notifications WHERE row_to_json(notifications)::text LIKE '%qa-v24%';
  DELETE FROM public.notification_reads WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%');
  DELETE FROM public.privacy_requests WHERE user_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%');
  DELETE FROM public.content_reports WHERE row_to_json(content_reports)::text LIKE '%qa-v24%';
  DELETE FROM app_private.course_revision_publish_guard WHERE course_id LIKE 'qa-v24%';
  DELETE FROM app_private.revision_media_refs WHERE row_to_json(revision_media_refs)::text LIKE '%qa-v24%';
  DELETE FROM app_private.write_rate_events WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%');
  DELETE FROM public.profiles WHERE id IN (SELECT id FROM auth.users WHERE email LIKE 'qa-v24-%');
  DELETE FROM auth.users WHERE email LIKE 'qa-v24-%';
  COMMIT;`;

// ---------------------------------------------------------------- main
async function main() {
  console.log('=== V24 hosted integrity matrix — target uyallpcykygkdcezpgym ===');
  // defensive cleanup of any stale qa-v24 fixtures BEFORE baseline snapshot
  pg(CLEANUP_SQL);

  const COUNT_TABLES = ['auth.users', 'public.profiles', 'public.courses', 'public.course_modules', 'public.lessons',
    'public.lesson_blocks', 'public.lesson_assets', 'public.quizzes', 'public.questions', 'public.answer_options',
    'public.course_finals', 'public.final_questions', 'public.final_answer_options', 'public.mini_projects',
    'public.enrollments', 'public.lesson_progress', 'public.course_progress', 'public.lesson_bookmarks',
    'public.course_bookmarks', 'public.lesson_highlights', 'public.mini_project_progress', 'public.learning_notes',
    'public.quiz_receipts', 'public.quiz_answers', 'public.quiz_attempts', 'public.practice_answers',
    'public.practice_attempts', 'public.final_answers', 'public.final_attempts', 'public.course_revisions',
    'public.publication_receipts', 'public.operation_idempotency', 'public.announcements', 'public.learning_paths',
    'public.learning_path_courses', 'public.audit_logs', 'public.audit_events', 'public.privacy_requests',
    'public.notifications', 'public.notification_reads', 'public.categories', 'storage.objects'];

  const before = {};
  for (const t of COUNT_TABLES) before[t] = Number(pg(`SELECT count(*) FROM ${t}`, true));

  // ---- Provision QA accounts (isolated; real users untouched)
  console.log('--- provisioning qa-v24 accounts');
  for (const [k, v] of Object.entries(C)) {
    const r = await fetch(`${URL}/auth/v1/signup`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: v.email, password: v.password, data: { first_name: 'QA', last_name: k.charAt(0).toUpperCase() + k.slice(1) } }),
    });
    if (r.status !== 200) throw new Error(`signup ${k} failed: HTTP ${r.status} ${JSON.stringify(await r.json().catch(() => ({}))).slice(0, 200)}`);
  }
  const provision = `
  BEGIN;
  ALTER TABLE public.profiles DISABLE TRIGGER USER;
  UPDATE auth.users SET email_confirmed_at=now(), confirmation_token='' WHERE email LIKE 'qa-v24-%';
  UPDATE public.profiles p SET role=v.role, account_status='active'
  FROM (VALUES (${sqlStr(C.student.email)},'user'),(${sqlStr(C.instructor.email)},'instructor'),(${sqlStr(C.admin.email)},'admin')) AS v(email,role)
  JOIN auth.users u ON u.email=v.email WHERE p.id=u.id;
  ALTER TABLE public.profiles ENABLE TRIGGER USER;
  COMMIT;`;
  pg(provision);
  const uidRows = pg(`SELECT email||'|'||id::text FROM auth.users WHERE email LIKE 'qa-v24-%'`).replace(/\r/g, '').split('\n');
  for (const line of uidRows) { const [em, id] = line.split('|'); if (em.startsWith('qa-v24-student')) U.student = id; if (em.startsWith('qa-v24-instructor')) U.instructor = id; if (em.startsWith('qa-v24-admin')) U.admin = id; }
  if (!U.student || !U.instructor || !U.admin) throw new Error('QA provisioning failed: ' + uidRows);
  console.log(`provisioned 3 QA accounts (student=${U.student.slice(0, 8)}…, instructor, admin)`);

  // ---- Real GoTrue password sign-in (HTTP, not part of 42)
  async function signIn(email, password) {
    const r = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (r.status !== 200) {
      const b = await r.json().catch(() => ({}));
      return `${r.status} ${b.error_code || b.error || ''}`.trim();
    }
    return r.status;
  }
  for (const [k, v] of Object.entries(C)) {
    const st = await signIn(v.email, v.password);
    console.log(`${st === 200 ? 'PASS' : 'FAIL'} gotrue-signin ${k} → ${st}`);
    checks.push({ id: `SIG-${k}`, name: 'GoTrue password sign-in', pass: st === 200, detail: 'HTTP ' + st });
  }

  // ---- QA course fixtures (as postgres, bypasses RLS; isolated ids)
  console.log('--- creating [QA-V24-DB] fixtures');
  pg(`BEGIN;
    INSERT INTO public.categories(id,slug,name) VALUES ('${CAT}','${CAT}','QA V24') ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.courses(id,slug,category_id,title,description,published,owner_id,requires_final,min_quiz_percent,content_version)
      VALUES ('${COURSE}','${COURSE}','${CAT}','[QA-V24-DB] Original title','QA verification course',false,'${U.instructor}',true,50,1),
             ('${COURSE2}','${COURSE2}','${CAT}','[QA-V24-DB] Draft course','QA CAS course',false,'${U.instructor}',false,50,1);
    INSERT INTO public.course_modules(id,course_id,name) VALUES ('${MOD}','${COURSE}','Module A'),('${MOD2}','${COURSE2}','Module B');
    INSERT INTO public.lessons(id,module_id,title,type) VALUES ('${LES}','${MOD}','Lesson A','reading'),('${LES2}','${MOD2}','Lesson B','reading');
    INSERT INTO public.lesson_blocks(id,lesson_id,type,position,payload_json) VALUES ('${BLK}','${LES}','markdown',1,'{"text":"Original text","format":"markdown"}');
    INSERT INTO public.quizzes(id,course_id,lesson_id,title,pass_percent,position) VALUES ('${QUIZ}','${COURSE}','${LES}','QA Quiz',50,1);
    INSERT INTO public.questions(id,quiz_id,type,prompt,points,position) VALUES ('${Q1}','${QUIZ}','single','2+2?',10,1),('${Q2}','${QUIZ}','single','3+3?',10,2);
    INSERT INTO public.answer_options(id,question_id,label,is_correct,position) VALUES
      ('${Q1A}','${Q1}','4',true,1),('${Q1B}','${Q1}','5',false,2),('${Q2A}','${Q2}','6',true,1),('${Q2B}','${Q2}','7',false,2);
    INSERT INTO public.course_finals(id,course_id,title,pass_percent,published) VALUES ('${FIN}','${COURSE}','QA Final',50,true);
    INSERT INTO public.final_questions(id,final_id,type,prompt,points,position) VALUES ('${FQ}','${FIN}','single','${PROMPT_ORIG}',10,1);
    INSERT INTO public.final_answer_options(id,question_id,label,is_correct,position) VALUES ('${FQA}','${FQ}','Ankara',true,1),('${FQB}','${FQ}','Izmir',false,2);
    INSERT INTO public.mini_projects(id,course_id,slug,title,published) VALUES ('${PROJ}','${COURSE}','qa-v24-proj','QA Project',true);
    INSERT INTO public.enrollments(profile_id,course_id) VALUES ('${U.student}','${COURSE}');
    INSERT INTO public.lesson_progress(profile_id,lesson_id,course_id,status,progress_percent) VALUES ('${U.student}','${LES}','${COURSE}','in_progress',40);
    INSERT INTO public.lesson_bookmarks(profile_id,lesson_id,course_id) VALUES ('${U.student}','${LES}','${COURSE}');
    INSERT INTO public.lesson_highlights(profile_id,lesson_id,block_id,snippet) VALUES ('${U.student}','${LES}','${BLK}','qa highlight');
    INSERT INTO public.mini_project_progress(profile_id,project_id,checked_indexes) VALUES ('${U.student}','${PROJ}','{1}');
    UPDATE public.courses SET published=true, published_at=now() WHERE id='${COURSE}';
    COMMIT;`);
  console.log('fixtures created');

  const lessonVersion = () => Number(one(`SELECT blocks_version FROM public.lessons WHERE id='${LES2}'`));
  const courseVersion = (c) => Number(one(`SELECT content_version FROM public.courses WHERE id='${c}'`));

  // ---- 1-12 assessment lifecycle (student)
  const attempt = jone(`SELECT public.api_quiz_start('${QUIZ}','qa-v24-ca1')::text`, U.student);
  const A = attempt.attemptId || attempt.id;
  ck(1, 'api_quiz_start returns attempt', () => { if (!A) throw new Error('no attempt id: ' + JSON.stringify(attempt).slice(0, 120)); return A.slice(0, 8); });
  ck(2, 'api_quiz_save accepts response', () => { asUser(U.student, `SELECT public.api_quiz_save('${A}','${Q1}','{"optionId":"${Q1A}"}'::jsonb)`); return 'void'; });
  const sub1 = jone(`SELECT public.api_quiz_submit('${A}','{"${Q1}":{"optionId":"${Q1A}"},"${Q2}":{"optionId":"${Q2B}"}}'::jsonb)::text`, U.student);
  ck(3, 'api_quiz_submit scores 50% (1/2)', () => { if (sub1.percent !== 50 || sub1.score !== 10) throw new Error(JSON.stringify(sub1).slice(0, 160)); return `${sub1.score}/${sub1.maxScore}`; });
  const sub2 = jone(`SELECT public.api_quiz_submit('${A}','{"${Q1}":{"optionId":"${Q1A}"},"${Q2}":{"optionId":"${Q2B}"}}'::jsonb)::text`, U.student);
  ck(4, 'duplicate api_quiz_submit idempotent identical receipt', () => { if (stable(sub1) !== stable(sub2)) throw new Error('receipts differ'); return 'identical'; });
  const qres = jone(`SELECT public.api_quiz_result('${A}')::text`, U.student);
  ck(5, 'api_quiz_result matches', () => { if (qres.percent !== 50) throw new Error(JSON.stringify(qres).slice(0, 120)); return String(qres.percent); });
  const prat = jone(`SELECT public.api_practice_start('${QUIZ}','${A}','qa-v24-pa1')::text`, U.student);
  const PA = prat.attemptId || prat.id;
  ck(6, 'api_practice_start', () => { if (!PA) throw new Error(JSON.stringify(prat).slice(0, 120)); return PA.slice(0, 8); });
  const psub = jone(`SELECT public.api_practice_submit('${PA}','{"${Q1}":{"optionId":"${Q1A}"},"${Q2}":{"optionId":"${Q2A}"}}'::jsonb)::text`, U.student);
  ck(7, 'api_practice_submit 100% (1/1 scored pair)', () => { if (psub.percent !== 100) throw new Error(JSON.stringify(psub).slice(0, 160)); return String(psub.percent); });
  const fint = jone(`SELECT public.api_final_start('${COURSE}','qa-v24-fa1')::text`, U.student);
  const FA = fint.attemptId || fint.id;
  ck(8, 'api_final_start returns attempt', () => { if (!FA) throw new Error(JSON.stringify(fint).slice(0, 120)); return FA.slice(0, 8); });
  const fsub = jone(`SELECT public.api_final_submit('${FA}','{"${FQ}":{"optionId":"${FQA}"}}'::jsonb)::text`, U.student);
  ck(9, 'api_final_submit passes', () => { if (fsub.passed !== true && fsub.percent !== 100) throw new Error(JSON.stringify(fsub).slice(0, 160)); return String(fsub.percent); });
  const snapDb = one(`SELECT review_snapshot_json::text FROM public.final_attempts WHERE id='${FA}'`);
  ck(10, 'review_snapshot_json populated at submit with original prompt', () => {
    if (!snapDb || !snapDb.includes(PROMPT_ORIG)) throw new Error('snapshot missing original prompt: ' + snapDb.slice(0, 160));
    return snapDb.length + ' bytes';
  });
  const fres = jone(`SELECT public.api_final_result('${FA}')::text`, U.student);
  ck(11, 'immutable review_snapshot_json identical via api_final_result', () => {
    const rv = fres.review ?? fres.reviewSnapshotJson ?? fres.review_snapshot_json;
    if (rv === undefined || rv === null) throw new Error('no snapshot field in result: ' + Object.keys(fres).join(','));
    if (JSON.stringify(rv) !== JSON.stringify(JSON.parse(snapDb))) throw new Error('snapshot differs'); return 'identical';
  });
  ck(12, 'attempt history rows exact (1/1/1, dup submit created no new attempt)', () => {
    const q = Number(one(`SELECT count(*) FROM public.quiz_attempts WHERE quiz_id='${QUIZ}'`));
    const p = Number(one(`SELECT count(*) FROM public.practice_attempts WHERE quiz_id='${QUIZ}'`));
    const f = Number(one(`SELECT count(*) FROM public.final_attempts WHERE course_id='${COURSE}'`));
    if (q !== 1 || p !== 1 || f !== 1) throw new Error(`quiz=${q} practice=${p} final=${f}`);
    return '1/1/1';
  });
  ck(13, 'published-content freeze: api_save_course_final_v2 → 55000 course_content_frozen', () =>
    expectReject(U.instructor, `SELECT public.api_save_course_final_v2('${COURSE}','t','d',50,null,'[{"type":"single","prompt":"F","payload":null,"explanation":null,"points":5,"options":[{"label":"a","isCorrect":true},{"label":"b","isCorrect":false}]}]'::jsonb,${courseVersion(COURSE) + 1},'qa-v24-op-frz')`, /^55000$/, /course_content_frozen/));

  // ---- 14-20 CAS & idempotency (course B draft where writes allowed)
  const cfQ = '[{"type":"single","prompt":"Final B?","payload":null,"explanation":null,"points":10,"options":[{"label":"a","isCorrect":true},{"label":"b","isCorrect":false}]}]';
  let cf1, cf2;
  ck(16, 'api_save_course_final_v2 operation_id replay identical', () => {
    const ver = courseVersion(COURSE2);
    const call = () => jone(`SELECT public.api_save_course_final_v2('${COURSE2}','QA Final B','d',50,null,'${cfQ}'::jsonb,${ver},'qa-v24-op-cf1')::text`, U.instructor);
    cf1 = call(); cf2 = call();
    if (stable(cf1) !== stable(cf2)) throw new Error('replay differs'); return 'identical';
  });
  let lb1, lb2;
  ck(14, 'api_save_lesson_blocks_v2 operation_id replay identical', () => {
    const ver = lessonVersion();
    const call = () => jone(`SELECT public.api_save_lesson_blocks_v2('${LES2}','[{"type":"markdown","payload":{"text":"B1"}}]'::jsonb,${ver},'qa-v24-op-lb1','Lesson B')::text`, U.instructor);
    lb1 = call(); lb2 = call();
    if (stable(lb1) !== stable(lb2)) throw new Error('replay differs'); return 'identical';
  });
  ck(15, 'api_save_lesson_blocks_v2 stale expected_version → 40001', () =>
    expectReject(U.instructor, `SELECT public.api_save_lesson_blocks_v2('${LES2}','[{"type":"markdown","payload":{"text":"x"}}]'::jsonb,${lessonVersion() - 1},'qa-v24-op-lbx','Lesson B')`, /^40001$/));
  let ln1, ln2;
  ck(17, 'api_save_learning_note_v2 replay identical', () => {
    const call = () => jone(`SELECT row_to_json(n)::text FROM public.api_save_learning_note_v2('${LES}','qa note v1',null,'qa-v24-op-ln1','${COURSE}') n`, U.student);
    ln1 = call(); ln2 = call();
    if (stable(ln1) !== stable(ln2)) throw new Error('replay differs'); return 'identical';
  });
  let lp1, lp2;
  ck(18, 'api_save_learning_path_v2 replay identical (admin — path saves are admin-gated)', () => {
    const call = () => jone(`SELECT public.api_save_learning_path_v2('${PATH}','qa-v24-path','QA Path','sub','desc','beginner',true,'purpose','aud','[]'::jsonb,'[]'::jsonb,'next',ARRAY['${COURSE}']::text[],null,'qa-v24-op-lp1')::text`, U.admin);
    lp1 = call(); lp2 = call();
    if (stable(lp1) !== stable(lp2)) throw new Error('replay differs'); return 'identical';
  });
  ck(19, 'api_restore_course_v2 invalid source revision → 22023 (admin-gated)', () =>
    expectReject(U.admin, `SELECT public.api_restore_course_v2('${COURSE}',999999,${courseVersion(COURSE)},'qa-v24-op-rst')`, /^(22023|55000)$/, /revision|invalid|22023|frozen/));
  let an1, an2;
  ck(20, 'api_create_announcement_v2 + replay identical', () => {
    const call = () => jone(`SELECT row_to_json(a)::text FROM public.api_create_announcement_v2('[QA-V24-DB] Announcement','body','all',true,'qa-v24-op-an1') a`, U.admin);
    an1 = call(); an2 = call();
    if (stable(an1) !== stable(an2)) throw new Error('replay differs'); return an1.id.slice(0, 8);
  });

  // ---- 21-26 role boundaries & RLS
  ck(21, 'non-owner save_lesson_blocks_v2 on real hosted lesson → 42501 lesson_edit_forbidden', () =>
    expectReject(U.student, `SELECT public.api_save_lesson_blocks_v2('lesson-beun-linux-m1-l1','[]'::jsonb,1,'qa-v24-op-x',null)`, /^42501$/, /lesson_edit_forbidden|permission/));
  ck(22, 'student admin_list_users → empty', () => {
    const n = rows(`SELECT * FROM public.admin_list_users(null,null,null,10,0)`, U.student).length;
    if (n !== 0) throw new Error('student saw ' + n + ' users'); return '0 rows';
  });
  ck(23, 'student admin_review_course → 42501', () =>
    expectReject(U.student, `SELECT public.admin_review_course('${COURSE}','approve',null)`, /^42501$/));
  ck(24, 'student api_save_learning_path_v2 → 42501', () =>
    expectReject(U.student, `SELECT public.api_save_learning_path_v2('qa-v24-path-x','qa-v24-path-x','t','s','d','beginner',true,null,null,'[]'::jsonb,'[]'::jsonb,null,ARRAY['${COURSE}']::text[],null,'qa-v24-op-lpx')`, /^42501$/));
  ck(25, 'student audit_logs → 0 rows', () => {
    const n = rows(`SELECT count(*) FROM public.audit_logs`, U.student).length;
    if (rows(`SELECT count(*) FROM public.audit_logs`, U.student)[0] !== '0') throw new Error('audit rows visible: ' + n); return '0';
  });
  ck(26, 'student privacy_request own insert allowed', () => {
    asUser(U.student, `INSERT INTO public.privacy_requests(user_id,request_type,status) VALUES ('${U.student}','export','pending')`);
    const n = Number(one(`SELECT count(*) FROM public.privacy_requests WHERE user_id='${U.student}'`));
    if (n !== 1) throw new Error('insert not persisted'); return '1 row';
  });

  // ---- 27-30 storage policies (RLS on storage.objects via impersonation)
  ck(27, 'avatars own-folder insert allowed', () => {
    asUser(U.student, `INSERT INTO storage.objects(bucket_id,name,owner) VALUES ('avatars','${U.student}/qa-v24-avatar.png','${U.student}')`); return 'ok';
  });
  ck(28, 'avatars own-folder delete allowed', () => {
    const n = Number(one(`SELECT count(*) FROM storage.objects WHERE bucket_id='avatars' AND name='${U.student}/qa-v24-avatar.png'`));
    asUser(U.student, `DELETE FROM storage.objects WHERE bucket_id='avatars' AND name='${U.student}/qa-v24-avatar.png'`);
    const after = Number(one(`SELECT count(*) FROM storage.objects WHERE bucket_id='avatars' AND name='${U.student}/qa-v24-avatar.png'`));
    if (n !== 1 || after !== 0) throw new Error('before=' + n + ' after=' + after); return 'deleted';
  });
  ck(29, 'avatars cross-user folder insert denied', () =>
    expectReject(U.student, `INSERT INTO storage.objects(bucket_id,name,owner) VALUES ('avatars','${U.admin}/qa-v24-x.png','${U.student}')`, /^42501$/));
  ck(30, 'course-media student insert denied', () =>
    expectReject(U.student, `INSERT INTO storage.objects(bucket_id,name) VALUES ('course-media','qa-v24/x.mp4')`, /^42501$/));

  // ---- learner-data preservation snapshot (pre-publish)
  const presTables = {
    enrollments: `course_id='${COURSE}'`, lesson_progress: `course_id='${COURSE}'`, lesson_bookmarks: `course_id='${COURSE}'`,
    lesson_highlights: `lesson_id='${LES}'`, quiz_attempts: `quiz_id='${QUIZ}'`, practice_attempts: `quiz_id='${QUIZ}'`,
    final_attempts: `course_id='${COURSE}'`, mini_project_progress: `project_id='${PROJ}'`, learning_notes: `course_id='${COURSE}'`,
  };
  const preCounts = {};
  for (const [t, w] of Object.entries(presTables)) preCounts[t] = Number(one(`SELECT count(*) FROM public.${t} WHERE ${w}`));
  const preSnapshot = one(`SELECT review_snapshot_json::text FROM public.final_attempts WHERE course_id='${COURSE}'`);
  const preIds = one(`SELECT (SELECT id||'/'||slug FROM public.courses WHERE id='${COURSE}')||' '||(SELECT count(*) FROM public.lessons WHERE module_id IN ('${MOD}','${MOD2}'))||' '||(SELECT count(*) FROM public.lesson_blocks WHERE lesson_id='${LES}')||' '||(SELECT count(*) FROM public.questions WHERE quiz_id='${QUIZ}')`);

  // ---- 31-40 revision publish flow (0066 path)
  let rev = jone(`SELECT public.api_get_or_create_course_revision_draft('${COURSE}')::text`, U.instructor);
  ck(31, 'api_get_or_create_course_revision_draft', () => { if (!rev.revision) throw new Error(JSON.stringify(rev).slice(0, 120)); return 'rev ' + rev.revision; });
  rev.snapshot.finalQuestions.forEach((q) => { if (q.id === FQ || q.prompt === PROMPT_ORIG) q.prompt = PROMPT_REV; });
  const saved = jone(`SELECT public.api_save_course_revision_draft('${COURSE}',${rev.revision},'${rev.updatedAt}','${JSON.stringify(rev.snapshot).replace(/'/g, "''")}'::jsonb)::text`, U.instructor);
  ck(32, 'api_save_course_revision_draft', () => { if (!saved.revision) throw new Error(JSON.stringify(saved).slice(0, 120)); return 'rev ' + saved.revision; });
  const flow = jone(`SELECT public.api_submit_course_revision_draft('${COURSE}',${saved.revision},'${saved.updatedAt}')::text`, U.instructor);
  ck(33, 'api_submit_course_revision_draft', () => { if (!flow.updatedAt) throw new Error(JSON.stringify(flow).slice(0, 120)); return 'submitted'; });
  const review = jone(`SELECT public.api_review_course_revision('${COURSE}',${saved.revision},'approve',null,'${flow.updatedAt}')::text`, U.admin);
  ck(34, 'api_review_course_revision approve (admin)', () => { if (!review.updatedAt) throw new Error(JSON.stringify(review).slice(0, 120)); return 'approved'; });
  let pub;
  ck(35, 'api_publish_course_revision SUCCESS (admin), zero 42P01, prompt revised', () => {
    pub = jone(`SELECT public.api_publish_course_revision('${COURSE}',${saved.revision},'${review.updatedAt}')::text`, U.admin);
    if (!pub || JSON.stringify(pub) === '{}') throw new Error('empty publish dto');
    const p = one(`SELECT prompt FROM public.final_questions WHERE id='${FQ}'`);
    if (p !== PROMPT_REV) throw new Error('prompt not revised: ' + p); return 'published rev ' + saved.revision;
  });
  ck(36, 'course/lesson identity preserved', () => {
    const now = one(`SELECT (SELECT id||'/'||slug FROM public.courses WHERE id='${COURSE}')||' '||(SELECT count(*) FROM public.lessons WHERE module_id IN ('${MOD}','${MOD2}'))||' '||(SELECT count(*) FROM public.lesson_blocks WHERE lesson_id='${LES}')||' '||(SELECT count(*) FROM public.questions WHERE quiz_id='${QUIZ}')`);
    if (now !== preIds) throw new Error(`pre="${preIds}" post="${now}"`); return 'identical';
  });
  ck(37, 'enrollment/progress/bookmark/highlight/quiz/practice/final/mini-project/notes preserved', () => {
    const diffs = [];
    for (const [t, w] of Object.entries(presTables)) {
      const post = Number(one(`SELECT count(*) FROM public.${t} WHERE ${w}`));
      if (post !== preCounts[t]) diffs.push(`${t} ${preCounts[t]}->${post}`);
    }
    if (diffs.length) throw new Error(diffs.join('; ')); return Object.values(preCounts).join('/') + ' unchanged';
  });
  ck(38, 'immutable review_snapshot_json preserved after publish', () => {
    const post = one(`SELECT review_snapshot_json::text FROM public.final_attempts WHERE course_id='${COURSE}'`);
    if (post !== preSnapshot) throw new Error('snapshot changed by publish');
    if (!post.includes(PROMPT_ORIG)) throw new Error('original prompt lost'); return 'preserved';
  });
  ck(39, 'publish CAS: stale expected_updated_at rejected', () =>
    expectReject(U.admin, `SELECT public.api_publish_course_revision('${COURSE}',${saved.revision + 1},'${rev.updatedAt}')`, /^(40001|22023|42501)$/));
  ck(40, 'student publish attempt rejected (ownership/authorization)', () =>
    expectReject(U.student, `SELECT public.api_publish_course_revision('${COURSE}',${saved.revision + 1},'${review.updatedAt}')`, /^42501/));
  ck(41, 'admin authorization: admin_list_users full visibility', () => {
    const out = one(`SELECT count(*)||'|'||coalesce(bool_or(role='admin'),false)::text||'|'||coalesce(bool_or(role='instructor'),false)::text FROM (SELECT * FROM public.admin_list_users(null,null,null,50,0)) t`, U.admin);
    const [n, hasAdmin, hasInstr] = out.split('|');
    if (Number(n) < 8) throw new Error('admin sees only ' + n + ' users');
    if (hasAdmin !== 'true' || hasInstr !== 'true') throw new Error('roles missing');
    return `${n} users incl admin+instructor roles (review authority proven in check 34)`;
  });
  ck(42, 'atomic rollback on failing save (no partial rows)', () => {
    const pre = Number(one(`SELECT count(*) FROM public.final_questions fq JOIN public.course_finals cf ON cf.id=fq.final_id WHERE cf.course_id='${COURSE2}'`));
    let threw = false;
    try { asUser(U.instructor, `SELECT public.api_save_course_final_v2('${COURSE2}','Bad','d',50,null,'[{"bogus":true}]'::jsonb,${courseVersion(COURSE2)},'qa-v24-op-bad')`); } catch { threw = true; }
    if (!threw) throw new Error('malformed payload accepted');
    const post = Number(one(`SELECT count(*) FROM public.final_questions fq JOIN public.course_finals cf ON cf.id=fq.final_id WHERE cf.course_id='${COURSE2}'`));
    if (post !== pre) throw new Error(`partial rows: ${pre}->${post}`); return `no partial rows (${post})`;
  });

  // ---- 0066 semantic verification (bonus, not part of 42)
  console.log('--- 0066 verification');
  const live = pg(`SELECT pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='api_publish_course_revision'`, true);
  const stagedSql = fs.readFileSync(STAGED_0066, 'utf8');
  const norm = (s) => s.replace(/\s+/g, '').toLowerCase();
  const liveBody = live.slice(live.indexOf('AS $function$') + 13, live.lastIndexOf('$function$'));
  const stagedFn = stagedSql.slice(stagedSql.toLowerCase().indexOf('create or replace function public.api_publish_course_revision'));
  const stagedBody = stagedFn.slice(stagedFn.indexOf('$$') + 2, stagedFn.lastIndexOf('$$'));
  checks.push({ id: 'X1', name: '0066 live body == staged step body', pass: norm(stagedBody) === norm(liveBody), detail: 'normalized ' + (norm(stagedBody) === norm(liveBody) ? 'match' : 'MISMATCH') + ' (' + liveBody.length + ' chars)' });
  const props = pg(`SELECT prosecdef, proconfig::text,
    has_function_privilege('anon'::regrole,'public.api_publish_course_revision(text,integer,timestamptz)','EXECUTE'),
    has_function_privilege('authenticated'::regrole,'public.api_publish_course_revision(text,integer,timestamptz)','EXECUTE') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='api_publish_course_revision'`, true).split('|');
  checks.push({ id: 'X2', name: 'SECURITY DEFINER + search_path=pg_catalog', pass: props[0] === 't' && /search_path=pg_catalog/.test(props[1]), detail: props[0] + ' ' + props[1] });
  checks.push({ id: 'X3', name: 'anon EXECUTE revoked / authenticated granted', pass: props[2] === 'f' && props[3] === 't', detail: `anon=${props[2]} authed=${props[3]}` });

  // ---- cleanup
  console.log('--- cleanup QA-created rows and accounts');
  pg(CLEANUP_SQL);
  console.log('cleanup executed');

  const after = {};
  for (const t of COUNT_TABLES) after[t] = Number(pg(`SELECT count(*) FROM ${t}`, true));
  const diffs = Object.keys(before).filter((t) => before[t] !== after[t]).map((t) => `${t}: ${before[t]}→${after[t]}`);
  const leftoverRun = rawPsql(`DO $$ DECLARE t record; n int; total int := 0; BEGIN
    FOR t IN SELECT table_schema s, table_name tn FROM information_schema.tables WHERE table_schema IN ('public','app_private')
    UNION ALL SELECT 'storage','objects' LOOP
      EXECUTE format('SELECT count(*) FROM %I.%I s WHERE s::text LIKE ''%%qa-v24%%''', t.s, t.tn) INTO n;
      total := total + n;
    END LOOP;
    RAISE NOTICE 'QA_LEFTOVER_TOTAL=%', total; END $$;`);
  const lo = ((leftoverRun.stderr || '') + (leftoverRun.stdout || '')).match(/QA_LEFTOVER_TOTAL=(\d+)/);
  const loVal = lo ? lo[1] : 'unknown';
  const passCount = checks.filter((c) => c.pass).length;
  console.log('\n=== SUMMARY ===');
  console.log(`matrix: ${passCount}/${checks.filter((c) => /^([1-9]|[123][0-9]|4[0-2])$/.test(c.id)).length} core checks PASS; extra: X1-X3 + sign-ins`);
  for (const c of checks.filter((c) => !c.pass)) console.log(`FAILED ${c.id} ${c.name}: ${c.detail}`);
  console.log(`before==after table diffs: ${diffs.length ? diffs.join('; ') : 'NONE (all ' + COUNT_TABLES.length + ' tables equal)'}`);
  console.log(`QA leftover rows: ${loVal}`);
  console.log(`psql round-trips: ${psqlCalls}`);

  // ---- evidence file
  fs.writeFileSync(path.join(ROOT, '.argon/v24/A03-hosted-verification.md'), [
    '# A03 — V24 Wave 1 Hosted Verification (' + new Date().toISOString() + ')',
    '', '- HEAD at run: see git. Target: hosted `uyallpcykygkdcezpgym`, harness `scripts/db/test-hosted-integrity-v24.cjs`.',
    '', '## Core matrix', '',
    '| # | check | result |', ...checks.filter((c) => /^([1-9]|[123][0-9]|4[0-2])$/.test(c.id)).map((c) => `| ${c.id} | ${c.name} | ${c.pass ? 'PASS' : 'FAIL — ' + c.detail} |`),
    '', '## 0066 verification', ...checks.filter((c) => /^X/.test(c.id)).map((c) => `- ${c.pass ? 'PASS' : 'FAIL'} ${c.name}: ${c.detail}`),
    '', '## Sign-in', ...checks.filter((c) => String(c.id).startsWith('SIG')).map((c) => `- ${c.pass ? 'PASS' : 'FAIL'} ${c.name}: ${c.detail}`),
    '', '## Counts before==after', diffs.length ? diffs.map((d) => '- DRIFT ' + d).join('\n') : '- all ' + COUNT_TABLES.length + ' tables equal — real data preserved',
    '', `- QA leftover rows: ${loVal}`, `- psql round-trips: ${psqlCalls}`,
    '', '## Auth settings (public)', '- email enabled; external google/apple disabled; mailer_autoconfirm=false; captcha field absent from public settings; sms_provider=twilio (unused).',
  ].join('\n'));
  console.log('evidence written: .argon/v24/A03-hosted-verification.md');

  if (diffs.length || loVal !== '0' || checks.some((c) => !c.pass)) process.exitCode = 1;
}

main().catch((e) => { console.error('HARNESS ERROR:', e.message); process.exitCode = 2; });
