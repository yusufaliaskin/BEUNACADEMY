#!/usr/bin/env node
/*
 * 0068_learning_path_position_uniqueness — focused local PostgreSQL (PGlite) test.
 *
 * DEFECT (A03 wave, proven against hosted read-only probes on 2026-12):
 *   public.api_save_learning_path_v2 (hosted, applied) INSERTs into
 *   public.learning_paths WITHOUT the `position` column, so every learning path
 *   created through the studio RPC lands on learning_paths.position = 0
 *   (column default). The mobile client orders the published learning-path
 *   catalog by `position` (src/features/learning/data/supabaseStudentExtras.ts:70)
 *   and resolves the "next course" inside a path by `position`
 *   (src/features/assessment/data/supabaseAssessmentExtrasRepository.ts:483-497),
 *   so ties make the catalog order and the NextCourse pick non-deterministic.
 *   public.learning_path_courses has the same defect: it carries a `position`
 *   column with NO unique constraint, unlike course_modules / lessons /
 *   lesson_blocks which all pin UNIQUE(parent, position).
 *
 * WHAT THIS TEST PROVES (local PGlite only, no hosted contact):
 *   1. the unique ordering indexes exist after the migration;
 *   2. an insert without an explicit position receives a distinct, positive,
 *      monotonically increasing position (the RPC's omission is neutralised);
 *   3. an explicit position is preserved verbatim;
 *   4. a duplicate position is refused (23505) instead of silently duplicating;
 *   5. the migration is idempotent — applying it twice leaves the same catalog.
 *
 * The fixture reproduces the hosted column shape measured read-only via
 * information_schema (learning_paths.position integer NOT NULL DEFAULT 0;
 * learning_path_courses.position integer NOT NULL DEFAULT 0).
 *
 * Usage: node scripts/db/test-learning-path-positioning.cjs
 * Exit code: 0 = all checks pass, 1 = at least one check failed.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const migrationDir = path.join(root, 'supabase', 'migrations');
const MIGRATION = '0068_learning_path_position_uniqueness.sql';

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push({ name, pass: true });
    console.log('PASS', name);
  } catch (error) {
    results.push({ name, pass: false, error: error.message });
    console.error('FAIL', name, '-', error.message);
  }
}

const FIXTURE = `
-- The chain's roles (mirrors supabase/tests/role-and-content-fixtures.sql:6-12).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE TABLE public.learning_paths (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'beginner',
  published boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  estimated_minutes integer NOT NULL DEFAULT 0,
  purpose text,
  audience text,
  prerequisites_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  skills_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  next_steps text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.learning_path_courses (
  path_id text NOT NULL REFERENCES public.learning_paths(id) ON DELETE CASCADE,
  course_id text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  PRIMARY KEY (path_id, course_id)
);
`;

async function boot() {
  const db = new PGlite();
  await db.exec(FIXTURE);
  return db;
}

async function applyMigration(db) {
  const file = path.join(migrationDir, MIGRATION);
  if (!fs.existsSync(file)) {
    throw new Error('migration file missing: supabase/migrations/' + MIGRATION);
  }
  await db.exec(fs.readFileSync(file, 'utf8'));
}

async function indexDefs(db) {
  const rows = (await db.query(
    `select indexname, indexdef from pg_indexes where schemaname='public' and tablename = any($1::text[])`,
    [['learning_paths', 'learning_path_courses']])).rows;
  return rows.map((r) => r.indexdef).join('\n');
}

async function main() {
  const db = await boot();

  await check('0068 migration file exists', async () => {
    assert.ok(fs.existsSync(path.join(migrationDir, MIGRATION)), 'missing ' + MIGRATION);
  });

  await check('0068 applies cleanly on the hosted-shaped fixture', async () => {
    await applyMigration(db);
  });

  await check('unique ordering indexes exist for learning_paths and learning_path_courses', async () => {
    const defs = await indexDefs(db);
    assert.match(defs, /UNIQUE INDEX[^\n]*learning_paths[^\n]*\(?"?position"?\)/, 'missing UNIQUE (position) on learning_paths');
    assert.match(defs, /UNIQUE INDEX[^\n]*learning_path_courses[^\n]*\(path_id, ?"position"?\)/,
      'missing UNIQUE (path_id, position) on learning_path_courses');
  });

  await check('the position assignment trigger is installed on learning_paths', async () => {
    const rows = (await db.query(
      `select tgname from pg_trigger where not tgisinternal and tgrelid='public.learning_paths'::regclass`)).rows;
    const names = rows.map((r) => r.tgname);
    assert.ok(names.length >= 1, 'no trigger installed on learning_paths');
    assert.ok(names.some((n) => /assign|position/i.test(n)), 'unexpected trigger set: ' + names.join(', '));
  });

  await check('an insert without an explicit position receives a positive distinct position', async () => {
    await db.exec(`INSERT INTO public.learning_paths (id, slug, title) VALUES ('p1','s1','P1')`);
    await db.exec(`INSERT INTO public.learning_paths (id, slug, title) VALUES ('p2','s2','P2')`);
    const rows = (await db.query(`select id, position from public.learning_paths order by position`)).rows;
    assert.equal(rows.length, 2);
    for (const r of rows) {
      assert.ok(Number(r.position) > 0, 'position must be positive, got ' + r.position + ' for ' + r.id);
    }
    assert.notEqual(rows[0].position, rows[1].position, 'positions must be distinct');
    assert.ok(Number(rows[1].position) > Number(rows[0].position), 'positions must be strictly increasing');
  });

  await check('an explicit position is preserved verbatim', async () => {
    await db.exec(`INSERT INTO public.learning_paths (id, slug, title, position) VALUES ('p3','s3','P3', 42)`);
    const rows = (await db.query(`select position from public.learning_paths where id='p3'`)).rows;
    assert.equal(Number(rows[0].position), 42);
  });

  await check('a duplicate learning_paths position is refused (23505)', async () => {
    let failed = false;
    let message = '';
    try {
      await db.exec(`INSERT INTO public.learning_paths (id, slug, title, position) VALUES ('p4','s4','P4', 42)`);
    } catch (error) {
      failed = true;
      message = String(error.message || error);
    }
    assert.ok(failed, 'duplicate position must be rejected');
    assert.match(message, /23505|duplicate key|unique/i, 'expected a unique violation, got: ' + message);
  });

  await check('a duplicate (path_id, position) in learning_path_courses is refused (23505)', async () => {
    await db.exec(`INSERT INTO public.learning_path_courses (path_id, course_id, position) VALUES ('p1','c1',1)`);
    let failed = false;
    let message = '';
    try {
      await db.exec(`INSERT INTO public.learning_path_courses (path_id, course_id, position) VALUES ('p1','c2',1)`);
    } catch (error) {
      failed = true;
      message = String(error.message || error);
    }
    assert.ok(failed, 'duplicate (path_id, position) must be rejected');
    assert.match(message, /23505|duplicate key|unique/i, 'expected a unique violation, got: ' + message);
  });

  await check('the migration is idempotent: a second apply leaves the same catalog', async () => {
    const before = await indexDefs(db);
    const triggersBefore = (await db.query(
      `select tgname from pg_trigger where not tgisinternal and tgrelid='public.learning_paths'::regclass order by tgname`)).rows
      .map((r) => r.tgname).join(',');
    await applyMigration(db);
    const after = await indexDefs(db);
    const triggersAfter = (await db.query(
      `select tgname from pg_trigger where not tgisinternal and tgrelid='public.learning_paths'::regclass order by tgname`)).rows
      .map((r) => r.tgname).join(',');
    assert.equal(after, before, 'index catalog changed on second apply');
    assert.equal(triggersAfter, triggersBefore, 'trigger set changed on second apply');
  });

  await db.close();

  const failed = results.filter((r) => !r.pass);
  if (failed.length) {
    console.error('FAIL — ' + failed.length + ' of ' + results.length + ' checks failed');
    process.exit(1);
  }
  console.log('PASS — ' + results.length + ' checks');
  process.exit(0);
}

main().catch((error) => {
  console.error('FAIL harness —', error && error.stack ? error.stack : error);
  process.exit(1);
});
