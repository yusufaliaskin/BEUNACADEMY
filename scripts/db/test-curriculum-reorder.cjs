/* Isolated PGlite behavior test for the additive curriculum reorder RPCs. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/0042_transactional_curriculum_reorder.sql'), 'utf8');
const owner = '00000000-0000-0000-0000-000000000001';

async function expectSqlError(db, sql) {
  await assert.rejects(db.query(sql));
}

async function main() {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE authenticated;
      CREATE ROLE anon;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      CREATE TABLE public.courses (
        id text PRIMARY KEY, owner_id uuid NOT NULL, published boolean NOT NULL,
        review_status text NOT NULL
      );
      CREATE TABLE public.course_modules (
        id text PRIMARY KEY, course_id text NOT NULL REFERENCES public.courses(id),
        position integer NOT NULL, UNIQUE(course_id, position)
      );
      CREATE TABLE public.lessons (
        id text PRIMARY KEY, module_id text NOT NULL REFERENCES public.course_modules(id),
        position integer NOT NULL, UNIQUE(module_id, position)
      );
      CREATE FUNCTION public.has_active_account() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
      CREATE FUNCTION public.can_edit_course(p_course_id text, p_uid uuid) RETURNS boolean
      LANGUAGE sql STABLE AS $$
        SELECT EXISTS (SELECT 1 FROM public.courses c WHERE c.id = p_course_id AND c.owner_id = p_uid)
      $$;
      INSERT INTO public.courses VALUES
        ('c1', '${owner}', false, 'draft'),
        ('c2', '00000000-0000-0000-0000-000000000002', false, 'draft');
      INSERT INTO public.course_modules VALUES ('m1', 'c1', 1), ('m2', 'c1', 2), ('m3', 'c2', 1);
      INSERT INTO public.lessons VALUES ('l1', 'm1', 1), ('l2', 'm1', 2), ('l3', 'm2', 1), ('l4', 'm3', 1);
    `);
    await db.exec(migration);
    await db.query(`SELECT set_config('request.jwt.claim.sub', '${owner}', false)`);

    await db.query("SELECT public.api_reorder_course_modules('c1', '[\"m2\",\"m1\"]'::jsonb)");
    await db.query("SELECT public.api_reorder_module_lessons('m1', '[\"l2\",\"l1\"]'::jsonb)");
    assert.deepEqual((await db.query("SELECT id FROM public.course_modules WHERE course_id = 'c1' ORDER BY position")).rows,
      [{ id: 'm2' }, { id: 'm1' }]);
    assert.deepEqual((await db.query("SELECT id FROM public.lessons WHERE module_id = 'm1' ORDER BY position")).rows,
      [{ id: 'l2' }, { id: 'l1' }]);

    await expectSqlError(db, "SELECT public.api_reorder_course_modules('c1', '[\"m1\",\"m1\"]'::jsonb)");
    await expectSqlError(db, "SELECT public.api_reorder_course_modules('c1', '[\"m1\",\"m3\"]'::jsonb)");
    await expectSqlError(db, "SELECT public.api_reorder_module_lessons('m1', '[\"l1\",\"l4\"]'::jsonb)");
    assert.deepEqual((await db.query("SELECT id, position FROM public.course_modules WHERE course_id = 'c1' ORDER BY position")).rows,
      [{ id: 'm2', position: 1 }, { id: 'm1', position: 2 }]);
    assert.deepEqual((await db.query("SELECT id, position FROM public.lessons WHERE module_id = 'm1' ORDER BY position")).rows,
      [{ id: 'l2', position: 1 }, { id: 'l1', position: 2 }]);
    console.log('PASS transactional curriculum reorder, duplicate/wrong-parent rejection, and rollback preservation');
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
