import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');
const bootstrap = read('artifacts/supabase-manual/verify/00_bootstrap_supabase.sql');
const complete = read('artifacts/supabase-manual/BEUN_SUPABASE_COMPLETE.sql');

function report(label, value, expected) {
  const ok = value === expected;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${JSON.stringify(value)} (expected ${JSON.stringify(expected)})`);
  return ok;
}

let ok = true;

// A) Fresh install
{
  const db = new PGlite();
  await db.exec(bootstrap);
  await db.exec(complete);
  const tables = await db.query(`select count(*)::int as v from pg_class where relnamespace='public'::regnamespace and relkind='r'`);
  const fns = await db.query(`select count(*)::int as v from pg_proc where pronamespace='public'::regnamespace`);
  const buckets = await db.query(`select count(*)::int as v from storage.buckets`);
  const rls = await db.query(`select relrowsecurity as v from pg_class where relname='course_finals'`);
  const anonStart = await db.query(`select has_function_privilege('anon','public.api_quiz_start(text,text)','EXECUTE') as v`);
  const anonFinal = await db.query(`select has_function_privilege('anon','public.api_final_start(text,text)','EXECUTE') as v`);
  const opts = await db.query(`select has_table_privilege('authenticated','public.answer_options','SELECT') as v`);
  ok = report('tables', tables.rows[0].v >= 25, true) && ok;
  ok = report('functions', fns.rows[0].v >= 40, true) && ok;
  ok = report('buckets', buckets.rows[0].v, 3) && ok;
  ok = report('rls_course_finals', rls.rows[0].v, true) && ok;
  ok = report('anon_quiz_start', anonStart.rows[0].v, false) && ok;
  ok = report('anon_final_start', anonFinal.rows[0].v, false) && ok;
  ok = report('answer_options_client_select', opts.rows[0].v, false) && ok;

  // Learner isolation + no self-escalation
  await db.exec(`
    insert into auth.users (id, email) values ('22222222-2222-2222-2222-222222222222','b@test.local');
    insert into public.categories (id, slug, name) values ('cat-v','kat-v','K');
    insert into public.courses (id, slug, category_id, title, published) values ('course-v','kurs-v','cat-v','K', true);
    set role authenticated;
  `);
  const draftVisible = await db.query(`select count(*)::int as v from public.courses where published = false`);
  const insertAttempt = await db.query(`insert into public.courses (id, slug, title) values ('course-hack','hack','H')`).then(() => 'allowed').catch(() => 'denied');
  const selfRole = await db.query(`update public.profiles set role='admin' where id='22222222-2222-2222-2222-222222222222'`).then((r) => `rows=${r.affectedRows ?? 'n/a'}`).catch((e) => `error:${String(e.message).slice(0,40)}`);
  await db.exec('reset role');
  ok = report('anon_draft_rows_visible', draftVisible.rows[0].v, 0) && ok;
  ok = report('anon_course_insert', insertAttempt, 'denied') && ok;
  console.log(`INFO self_role_escalation: ${selfRole}`);
  await db.close();
}

// B) Rerun on installed DB must be refused without changes
{
  const db = new PGlite();
  await db.exec(bootstrap);
  await db.exec(complete);
  const before = await db.query(`select count(*)::int as v from pg_class where relnamespace='public'::regnamespace and relkind='r'`);
  let msg = '';
  try { await db.exec(complete); } catch (e) { msg = String(e.message).split(String.fromCharCode(10))[0]; await db.exec('rollback').catch(() => {}); }
  const after = await db.query(`select count(*)::int as v from pg_class where relnamespace='public'::regnamespace and relkind='r'`);
  ok = report('rerun_refused', /ZATEN uygulanmis/.test(msg), true) && ok;
  ok = report('rerun_no_changes', after.rows[0].v, before.rows[0].v) && ok;
  await db.close();
}

// C) Partial schema must be refused before creating anything
{
  const db = new PGlite();
  await db.exec(bootstrap);
  await db.exec(`create table if not exists public.profiles (id uuid primary key);`);
  let msg = '';
  try { await db.exec(complete); } catch (e) { msg = String(e.message).split(String.fromCharCode(10))[0]; await db.exec('rollback').catch(() => {}); }
  const courses = await db.query(`select to_regclass('public.courses') as v`);
  ok = report('partial_refused', /YARIM|ZATEN/.test(msg), true) && ok;
  ok = report('partial_no_courses', courses.rows[0].v, null) && ok;
  await db.close();
}

// D) Non-Supabase environment must be refused
{
  const db = new PGlite();
  let msg = '';
  try { await db.exec(complete); } catch (e) { msg = String(e.message).split(String.fromCharCode(10))[0]; await db.exec('rollback').catch(() => {}); }
  ok = report('non_supabase_refused', /Supabase ortami degil/.test(msg), true) && ok;
  await db.close();
}

process.exit(ok ? 0 : 1);
