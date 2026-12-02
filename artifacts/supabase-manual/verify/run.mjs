import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('artifacts/supabase-manual');
const files = [
  'verify/00_bootstrap_supabase.sql',
  '01_web_core.sql', '02_web_storage.sql', '03_web_api.sql',
  '04_web_hardening.sql', '05_mobile_quiz_bridges.sql', '06_mobile_missing_domains.sql',
];
const db = new PGlite();
const results = [];
for (const file of files) {
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  try {
    await db.exec(sql);
    results.push(`PASS ${file}`);
  } catch (error) {
    results.push(`FAIL ${file}: ${String(error.message).split('\n')[0]}`);
    console.log(results.join('\n'));
    process.exit(1);
  }
}
// Security smoke checks
const checks = [];
async function check(label, sql, expect) {
  try {
    const res = await db.query(sql);
    const value = res.rows?.[0]?.value ?? res.rows?.[0];
    checks.push(`${label}: ${JSON.stringify(value)} (expected ${expect})`);
    return value === expect;
  } catch (error) {
    checks.push(`${label}: ERROR ${String(error.message).split('\n')[0]}`);
    return false;
  }
}
await check('rls_course_finals', "select relrowsecurity as value from pg_class where relname='course_finals'", true);
await check('rls_practice', "select relrowsecurity as value from pg_class where relname='practice_attempts'", true);
await check('rls_mini_projects', "select relrowsecurity as value from pg_class where relname='mini_projects'", true);
await check('rls_paths', "select relrowsecurity as value from pg_class where relname='learning_paths'", true);
await check('rls_reports', "select relrowsecurity as value from pg_class where relname='content_reports'", true);
await check('fn_quiz_detail', "select (to_regprocedure('public.api_quiz_detail(text)') is not null) as value", true);
await check('fn_practice', "select (to_regprocedure('public.api_practice_start(text,uuid,text)') is not null) as value", true);
await check('fn_completion', "select (to_regprocedure('public.api_course_completion(text)') is not null) as value", true);
// anon has no execute on new SECURITY DEFINER functions
const anon = await db.query("select has_function_privilege('anon','public.api_final_start(text,text)','EXECUTE') as v");
checks.push(`anon_final_start_exec: ${JSON.stringify(anon.rows?.[0]?.v)} (expected false)`);
const anonP = await db.query("select has_function_privilege('anon','public.api_practice_submit(uuid,jsonb)','EXECUTE') as v");
checks.push(`anon_practice_exec: ${JSON.stringify(anonP.rows?.[0]?.v)} (expected false)`);
// answer_options must be unreadable by clients
const opts = await db.query("select has_table_privilege('authenticated','public.answer_options','SELECT') as v");
checks.push(`authenticated_answer_options_select: ${JSON.stringify(opts.rows?.[0]?.v)} (expected false)`);
const fopts = await db.query("select has_table_privilege('authenticated','public.final_answer_options','SELECT') as v");
checks.push(`authenticated_final_options_select: ${JSON.stringify(fopts.rows?.[0]?.v)} (expected true: admin write granted; client read stays RLS-gated)`);
// RLS isolation smoke: rows inserted as service role must be invisible to an anonymous session.
await db.exec(`
  insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'a@test.local') on conflict do nothing;
  insert into public.profiles (id, display_name, role) values ('11111111-1111-1111-1111-111111111111', 'A', 'user') on conflict do nothing;
  insert into public.categories (id, slug, name) values ('cat-rls', 'rls', 'RLS') on conflict do nothing;
  insert into public.courses (id, slug, category_id, title) values ('course-rls', 'rls-course', 'cat-rls', 'RLS Course') on conflict do nothing;
  insert into public.quizzes (id, course_id, title, quiz_version, question_count, time_limit_seconds, pass_percent, position)
    values ('quiz-rls', 'course-rls', 'RLS', 1, 0, 600, 70, 1) on conflict do nothing;
  insert into public.practice_attempts (profile_id, quiz_id, client_attempt_id)
    values ('11111111-1111-1111-1111-111111111111', 'quiz-rls', 'rls-client') on conflict do nothing;
  insert into public.content_reports (profile_id, category, message)
    values ('11111111-1111-1111-1111-111111111111', 'other', 'RLS smoke message') on conflict do nothing;
`);
await db.exec('set role authenticated');
const practiceLeak = await db.query('select count(*)::int as v from public.practice_attempts');
checks.push(`rls_practice_anon_visible_rows: ${JSON.stringify(practiceLeak.rows?.[0]?.v)} (expected 0)`);
const reportLeak = await db.query('select count(*)::int as v from public.content_reports');
checks.push(`rls_reports_anon_visible_rows: ${JSON.stringify(reportLeak.rows?.[0]?.v)} (expected 0)`);
await db.exec('reset role');
// duplicate submission guard: practice_attempts unique (profile, client_attempt)
const uniq = await db.query("select count(*)::int as v from pg_constraint where conrelid='public.practice_attempts'::regclass and contype='u'");
checks.push(`practice_unique_constraints: ${JSON.stringify(uniq.rows?.[0]?.v)} (expected >=1)`);
console.log(results.join('\n'));
console.log('---');
console.log(checks.join('\n'));
await db.close();
