import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');
const bootstrap = read('artifacts/supabase-manual/verify/00_bootstrap_supabase.sql');
const web = ['01_web_core.sql', '02_web_storage.sql', '03_web_api.sql', '04_web_hardening.sql']
  .map((f) => read(`artifacts/supabase-manual/${f}`));
const mobile = read('artifacts/supabase-manual/MOBILE_ALL_IN_ONE.sql');

// A) Preconditions satisfied: apply twice (idempotency), then RLS/RPC checks
{
  const db = new PGlite();
  await db.exec(bootstrap);
  for (const sql of web) await db.exec(sql);
  await db.exec(mobile);
  await db.exec(mobile); // rerun must not fail
  const r = await db.query("select relrowsecurity as v from pg_class where relname='course_finals'");
  const fn = await db.query("select (to_regprocedure('public.api_quiz_detail(text)') is not null) as v");
  const anon = await db.query("select has_function_privilege('anon','public.api_final_start(text,text)','EXECUTE') as v");
  console.log('A: mobile applied twice OK; rls=', r.rows[0].v, 'fn=', fn.rows[0].v, 'anon_exec=', anon.rows[0].v);
  await db.close();
}

// B) Preconditions missing: must fail before creating anything
{
  const db = new PGlite();
  await db.exec(bootstrap);
  let failed = false;
  let message = '';
  try {
    await db.exec(mobile);
  } catch (error) {
    failed = true;
    message = String(error.message).split('\n')[0];
  }
  const created = await db.query("select to_regclass('public.practice_attempts') as v");
  console.log('B: failed=', failed, '| practice_attempts=', created.rows[0].v, '| msg=', message.slice(0, 120));
  await db.close();
  if (!failed || created.rows[0].v !== null) process.exit(1);
}
