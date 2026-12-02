import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import {
  EXPECTED_COURSES,
  validateCatalogManifests,
  type CourseManifest,
  type QuestionManifest,
} from './catalog.schema';
import { loadCourseManifests } from './build-catalog-sql';

const ROOT_DIR = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(ROOT_DIR, 'supabase', 'migrations');
const CATALOG_SQL_PATH = path.join(ROOT_DIR, 'supabase', 'seed', 'catalog_5_courses.sql');
const ASSETS_COURSES_DIR = path.join(ROOT_DIR, 'assets', 'courses');

const MIGRATION_FILES = [
  '0001_core_identity_and_catalog.sql',
  '0002_learning_quiz_and_gamification.sql',
  '0003_personal_notifications_and_sync_fields.sql',
  '0004_rls_grants_views_and_triggers.sql',
  '0005_storage_buckets_and_policies.sql',
  '0006_quiz_receipts_and_atomic_rpcs.sql',
  '0007_d4_security_patch.sql',
  '0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql',
] as const;

const SUPABASE_STUB_SQL = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS storage;

CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY,
  email text UNIQUE,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), current_user::text);
$$;

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
$$;

CREATE TABLE IF NOT EXISTS storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  owner uuid,
  public boolean NOT NULL DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text REFERENCES storage.buckets(id) ON DELETE CASCADE,
  name text NOT NULL,
  owner uuid,
  owner_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket_id, name)
);

CREATE OR REPLACE FUNCTION storage.foldername(name text)
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN position('/' in name) = 0 THEN ARRAY[]::text[]
    ELSE (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
  END;
$$;

REVOKE ALL ON SCHEMA auth FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM PUBLIC;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role;

REVOKE ALL ON SCHEMA storage FROM PUBLIC;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT SELECT ON storage.buckets TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;
`;

async function withRole<T>(
  db: PGlite,
  role: 'anon' | 'authenticated' | 'service_role',
  userId: string | null,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE ${role};`);
    await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true);`, [userId ?? '']);
    await tx.query(`SELECT set_config('request.jwt.claim.role', $1, true);`, [role]);
    return fn(tx);
  });
}

function verifySvgAssets(manifests: CourseManifest[]): string[] {
  const errors: string[] = [];
  for (const m of manifests) {
    for (const mod of m.modules) {
      for (const l of mod.lessons) {
        if (!l.quiz) continue;
        for (const q of l.quiz.questions) {
          if (q.type !== 'image') continue;
          const imageUrl = String(q.payload.imageUrl ?? '');
          const fileName = path.basename(imageUrl);
          const localSvgPath = path.join(ASSETS_COURSES_DIR, m.course.id, fileName);
          if (!fs.existsSync(localSvgPath)) {
            errors.push(`[SVG_MISSING] ${q.id}: expected SVG asset at ${localSvgPath}`);
            continue;
          }
          const svgContent = fs.readFileSync(localSvgPath, 'utf8');
          if (!svgContent.includes('<svg') || !svgContent.includes('</svg>')) {
            errors.push(`[SVG_INVALID] ${q.id}: ${localSvgPath} is not a valid SVG document`);
          }
        }
      }
    }
  }
  return errors;
}

function buildCorrectAnswerPayload(q: QuestionManifest): Record<string, unknown> {
  switch (q.type) {
    case 'single':
    case 'boolean': {
      const correct = q.options.find((o) => o.isCorrect);
      if (!correct) throw new Error(`No correct option for ${q.id}`);
      return { type: q.type, selectedOptionId: correct.id };
    }
    case 'multiple': {
      const ids = q.options.filter((o) => o.isCorrect).map((o) => o.id);
      return { type: 'multiple', selectedOptionIds: ids };
    }
    case 'fill': {
      const correct = q.options.find((o) => o.isCorrect);
      if (!correct) throw new Error(`No fill answer for ${q.id}`);
      return { type: 'fill', text: correct.label };
    }
    case 'ordering': {
      const ordered = [...q.options]
        .sort((a, b) => Number(a.matchKey) - Number(b.matchKey))
        .map((o) => o.id);
      return { type: 'ordering', orderedOptionIds: ordered };
    }
    case 'matching': {
      const pairs: Record<string, string> = {};
      for (const o of q.options) {
        pairs[o.id] = o.matchKey ?? '';
      }
      return { type: 'matching', pairs };
    }
    case 'image': {
      const correct = q.options.find((o) => o.isCorrect);
      if (!correct?.matchKey) throw new Error(`No image region matchKey for ${q.id}`);
      return { type: 'image', selection: { kind: 'region', regionId: correct.matchKey } };
    }
  }
}

async function verifyPgliteDoubleLoadAndSmoke(manifests: CourseManifest[]): Promise<void> {
  assert.ok(fs.existsSync(CATALOG_SQL_PATH), `Missing generated SQL file: ${CATALOG_SQL_PATH}`);
  const catalogSql = fs.readFileSync(CATALOG_SQL_PATH, 'utf8');

  // Guard: no destructive statements in executable SQL of catalog_5_courses.sql
  const executableSql = catalogSql.replace(/^--.*$/gm, '');
  assert.equal(/\bTRUNCATE\b/i.test(executableSql), false, 'catalog_5_courses.sql must never contain TRUNCATE');
  assert.equal(/\bDELETE\s+FROM\b/i.test(executableSql), false, 'catalog_5_courses.sql must never contain DELETE FROM');
  assert.equal(/\bDROP\s+TABLE\b/i.test(executableSql), false, 'catalog_5_courses.sql must never contain DROP TABLE');

  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STUB_SQL);
    for (const file of MIGRATION_FILES) {
      const fullPath = path.join(MIGRATIONS_DIR, file);
      assert.ok(fs.existsSync(fullPath), `Missing migration: ${fullPath}`);
      await db.exec(fs.readFileSync(fullPath, 'utf8'));
    }

    // Seed a synthetic pre-existing AXON Web course to prove additive non-destructive coexistence
    await db.exec(`
      INSERT INTO public.categories (id, slug, name, description, accent, artwork_key, position)
      VALUES ('cat-axon-legacy', 'axon-legacy', 'AXON Legacy', 'Existing web category', '#111111', 'cat-axon', 99)
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.courses (id, slug, category_id, title, difficulty, language, published, content_version)
      VALUES ('course-axon-ai-101', 'yapay-zekaya-giris', 'cat-axon-legacy', 'AXON Web Mevcut Kurs', 'beginner', 'tr', true, 1)
      ON CONFLICT (id) DO NOTHING;
    `);

    // RUN #1
    await db.exec(catalogSql);

    // RUN #2 (idempotency check)
    await db.exec(catalogSql);

    const expectedBeunCourses = EXPECTED_COURSES.map((c) => c.courseId);
    const counts = await db.query<{
      courses: string;
      modules: string;
      lessons: string;
      quizzes: string;
      questions: string;
      options: string;
    }>(
      `SELECT
        (SELECT count(*) FROM public.courses WHERE id = ANY($1::text[])) AS courses,
        (SELECT count(*) FROM public.course_modules WHERE course_id = ANY($1::text[])) AS modules,
        (SELECT count(*) FROM public.lessons l JOIN public.course_modules cm ON cm.id = l.module_id WHERE cm.course_id = ANY($1::text[])) AS lessons,
        (SELECT count(*) FROM public.quizzes WHERE course_id = ANY($1::text[])) AS quizzes,
        (SELECT count(*) FROM public.questions q JOIN public.quizzes qz ON qz.id = q.quiz_id WHERE qz.course_id = ANY($1::text[])) AS questions,
        (SELECT count(*) FROM public.answer_options ao JOIN public.questions q ON q.id = ao.question_id JOIN public.quizzes qz ON qz.id = q.quiz_id WHERE qz.course_id = ANY($1::text[])) AS options;`,
      [expectedBeunCourses],
    );

    const row = counts.rows[0];
    assert.equal(Number(row?.courses), 5, 'Expected exactly 5 Beun courses after 2x load');
    assert.equal(Number(row?.modules), 15, 'Expected exactly 15 Beun modules after 2x load');
    assert.equal(Number(row?.lessons), 30, 'Expected exactly 30 Beun lessons after 2x load');
    assert.equal(Number(row?.quizzes), 15, 'Expected exactly 15 Beun quizzes after 2x load');
    assert.ok(Number(row?.questions) >= 60, `Expected >=60 Beun questions, got ${row?.questions}`);

    // Verify AXON Web existing course was preserved untouched
    const axonRow = await db.query<{ id: string; title: string }>(
      `SELECT id, title FROM public.courses WHERE id = 'course-axon-ai-101';`,
    );
    assert.equal(axonRow.rows.length, 1, 'Existing AXON Web course must be preserved');
    assert.equal(axonRow.rows[0]?.title, 'AXON Web Mevcut Kurs');

    // Verify zero fake XP / user rows were inserted by catalog_5_courses.sql
    const xpCnt = await db.query<{ count: string }>(`SELECT count(*) FROM public.xp_transactions;`);
    assert.equal(Number(xpCnt.rows[0]?.count), 0, 'Catalog seed must insert 0 xp_transactions');

    // Verify RLS: anon & student cannot read answer_options; answer_options_view hides fill/image
    const studentId = '11111111-1111-4111-8111-111111111111';
    await db.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data)
       VALUES ($1, 'catalog-smoke@beun.test', '{"display_name":"Test Öğrenci"}'::jsonb);`,
      [studentId],
    );

    await withRole(db, 'authenticated', studentId, async (tx) => {
      const directKeys = await tx.query(`SELECT * FROM public.answer_options;`);
      assert.equal(directKeys.rows.length, 0, 'Student must see 0 rows in public.answer_options');

      const leakedFillImg = await tx.query<{ count: string }>(
        `SELECT count(*) FROM public.answer_options_view aov
         JOIN public.questions q ON q.id = aov.question_id
         WHERE q.type IN ('fill', 'image');`,
      );
      assert.equal(Number(leakedFillImg.rows[0]?.count), 0, 'answer_options_view must hide fill & image keys');
    });

    // Smoke test: enroll + submit_quiz_verified across ALL 15 quizzes (all 5 courses, all 7 types)
    for (const m of manifests) {
      await withRole(db, 'authenticated', studentId, async (tx) => {
        await tx.query(`SELECT public.enroll_in_course($1);`, [m.course.id]);
      });

      for (const mod of m.modules) {
        const l2 = mod.lessons[1];
        assert.ok(l2?.quiz, `Missing quiz on ${l2?.id}`);
        const quiz = l2.quiz;
        const answers: Record<string, Record<string, unknown>> = {};
        for (const q of quiz.questions) {
          answers[q.id] = buildCorrectAnswerPayload(q);
        }
        const requestHash = crypto
          .createHash('sha256')
          .update(JSON.stringify(answers))
          .digest('hex');
        const attemptId = `smoke-${quiz.id}-1`;

        const result = await withRole(db, 'authenticated', studentId, async (tx) => {
          const res = await tx.query<{ submit_quiz_verified: { status: string; receipt: { passed: boolean; percent: number; lessonCompleted: boolean; outcomes: { correct: boolean; explanation: string | null }[] } } }>(
            `SELECT public.submit_quiz_verified($1, $2, $3, $4, $5::jsonb);`,
            [quiz.id, quiz.quizVersion, attemptId, requestHash, JSON.stringify(answers)],
          );
          return res.rows[0]?.submit_quiz_verified;
        });

        assert.equal(result?.status, 'VERIFIED', `${quiz.id} must return VERIFIED`);
        assert.equal(result?.receipt.passed, true, `${quiz.id} must pass with 100% correct answers`);
        assert.equal(result?.receipt.percent, 100, `${quiz.id} expected 100%, got ${result?.receipt.percent}`);
        assert.equal(result?.receipt.lessonCompleted, true, `${quiz.id} must atomically complete ${l2.id}`);
        assert.equal(result?.receipt.outcomes.length, quiz.questions.length);
        for (const o of result?.receipt.outcomes ?? []) {
          assert.equal(o.correct, true);
          assert.ok(o.explanation && o.explanation.length > 20, 'Verified receipt must return compiled explanation');
        }
      }
    }

    console.log(
      `[PGlite OK] 2x idempotent load passed: 5 courses, 15 modules, 30 lessons, 15 quizzes, ${row?.questions} questions, ${row?.options} answer_options; AXON Web preserved; RLS verified; 15/15 quizzes graded 100% VERIFIED via submit_quiz_verified.`,
    );
  } finally {
    await db.close();
  }
}

async function main(): Promise<void> {
  const manifests = loadCourseManifests();
  const report = validateCatalogManifests(manifests);
  const svgErrors = verifySvgAssets(manifests);
  const allErrors = [...report.errors, ...svgErrors];

  if (allErrors.length > 0) {
    console.error(`Catalog validation FAILED (${allErrors.length} error(s)):`);
    for (const err of allErrors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('[Schema OK]', JSON.stringify(report.stats, null, 2));

  await verifyPgliteDoubleLoadAndSmoke(manifests);
}

main().catch((err) => {
  console.error('[Validation Error]', err);
  process.exit(1);
});
