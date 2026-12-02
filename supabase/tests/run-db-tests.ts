import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { runD2TransactionTests } from './d2-transactions.test';
import { runD4CompatibilitySecurityTests } from './d4-compatibility-security.test';

const ROOT_DIR = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(ROOT_DIR, 'supabase', 'migrations');
const SEED_FILE = path.join(ROOT_DIR, 'supabase', 'seed', 'dev_seed.sql');

const EXPECTED_MIGRATIONS = [
  '0001_core_identity_and_catalog.sql',
  '0002_learning_quiz_and_gamification.sql',
  '0003_personal_notifications_and_sync_fields.sql',
  '0004_rls_grants_views_and_triggers.sql',
  '0005_storage_buckets_and_policies.sql',
  '0006_quiz_receipts_and_atomic_rpcs.sql',
  '0007_d4_security_patch.sql',
  '0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql',
  '0009_question_explanation_confidentiality.sql',
  '0010_record_study_minutes_v2.sql',
  '0011_text_download_manifest.sql',
  '0012_lesson_video_versions.sql',
  '0013_text_manifest_rich_blocks.sql',
] as const;

const IDS = {
  studentA: '11111111-1111-4111-8111-111111111111',
  studentB: '22222222-2222-4222-8222-222222222222',
  admin: '99999999-9999-4999-8999-999999999999',
} as const;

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
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), current_user::text);
$$;

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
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
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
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

type RoleKind = 'anon' | 'authenticated' | 'service_role';

async function withRole<T>(
  db: PGlite,
  role: RoleKind,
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

async function expectError(
  label: string,
  fn: () => Promise<unknown>,
  expectedCodes?: readonly string[],
): Promise<void> {
  let caught: unknown;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, `Expected failure for [${label}], but query succeeded`);
  if (expectedCodes && expectedCodes.length > 0) {
    const code = (caught as { code?: string }).code ?? '';
    assert.ok(
      expectedCodes.includes(code),
      `[${label}] expected SQLSTATE in [${expectedCodes.join(', ')}], got "${code}" (${String(caught)})`,
    );
  }
}

interface TestCase {
  name: string;
  run: () => Promise<void>;
}

async function main(): Promise<void> {
  const tests: TestCase[] = [];
  const test = (name: string, run: () => Promise<void>) => {
    tests.push({ name, run });
  };

  const db = new PGlite();

  try {
    await db.exec(SUPABASE_STUB_SQL);

    for (const file of EXPECTED_MIGRATIONS) {
      const fullPath = path.join(MIGRATIONS_DIR, file);
      assert.ok(fs.existsSync(fullPath), `Missing migration file: ${fullPath}`);
      const sql = fs.readFileSync(fullPath, 'utf8');
      await db.exec(sql);
      if (file === EXPECTED_MIGRATIONS[4]) {
        // Exercise the original repeatable migrations before newer definitions exist.
        for (const earlyFile of EXPECTED_MIGRATIONS.slice(0, 5)) {
          await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, earlyFile), 'utf8'));
        }
      }
    }

    assert.ok(fs.existsSync(SEED_FILE), `Missing seed file: ${SEED_FILE}`);
    await db.exec(fs.readFileSync(SEED_FILE, 'utf8'));

    // Provision 3 test users (student-a, student-b, admin)
    await db.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data)
       VALUES
         ($1, 'student-a@beun.test', '{"display_name":"Öğrenci A"}'::jsonb),
         ($2, 'student-b@beun.test', '{"display_name":"Öğrenci B"}'::jsonb),
         ($3, 'admin@beun.test', '{"display_name":"Akademi Yönetici"}'::jsonb)
       ON CONFLICT (id) DO NOTHING;`,
      [IDS.studentA, IDS.studentB, IDS.admin],
    );
    await db.query(`UPDATE public.profiles SET role = 'admin' WHERE id = $1;`, [IDS.admin]);

    // Seed synthetic storage objects as superuser for read/isolation verification
    await db.exec(`
      INSERT INTO storage.objects (bucket_id, name, owner, metadata)
      VALUES
        ('course-covers', 'course-ai-101/cover.webp', '${IDS.admin}', '{"mimetype":"image/webp","size":102400}'::jsonb),
        ('user-avatars', '${IDS.studentA}/avatar.png', '${IDS.studentA}', '{"mimetype":"image/png","size":65536}'::jsonb),
        ('user-avatars', '${IDS.studentB}/avatar.png', '${IDS.studentB}', '{"mimetype":"image/png","size":65536}'::jsonb),
        ('lesson-media', 'course-ai-101/lesson-ai-intro/guide.pdf', '${IDS.admin}', '{"mimetype":"application/pdf","size":524288}'::jsonb),
        ('lesson-media', 'course-rn-201/lesson-rn-intro/slides.pdf', '${IDS.admin}', '{"mimetype":"application/pdf","size":524288}'::jsonb)
      ON CONFLICT (bucket_id, name) DO NOTHING;
    `);

    /* 1. Schema, Seed, and Turkish Normalization */
    test('01. Schema exposes all required tables, RLS flags, views, and storage buckets', async () => {
      const expectedTables = [
        'profiles',
        'user_preferences',
        'categories',
        'courses',
        'learning_paths',
        'learning_path_courses',
        'course_modules',
        'lessons',
        'lesson_blocks',
        'lesson_assets',
        'quizzes',
        'questions',
        'answer_options',
        'quiz_attempts',
        'quiz_answers',
        'quiz_receipts',
        'enrollments',
        'lesson_progress',
        'course_progress',
        'saved_items',
        'learning_notes',
        'learning_events',
        'xp_transactions',
        'user_levels',
        'missions',
        'mission_progress',
        'achievements',
        'user_achievements',
        'streak_days',
        'learning_activity',
        'notifications',
        'search_history',
        'contact_messages',
        'user_devices',
        'content_downloads',
        'operation_idempotency',
      ];
      const res = await db.query<{ tablename: string; rowsecurity: boolean }>(
        `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';`,
      );
      const map = new Map(res.rows.map((r) => [r.tablename, r.rowsecurity]));
      for (const tbl of expectedTables) {
        assert.equal(map.has(tbl), true, `Missing table public.${tbl}`);
        assert.equal(map.get(tbl), true, `RLS not enabled on public.${tbl}`);
      }

      const buckets = await db.query<{ id: string; public: boolean }>(
        `SELECT id, public FROM storage.buckets ORDER BY id;`,
      );
      assert.deepEqual(buckets.rows, [
        { id: 'course-covers', public: true },
        { id: 'lesson-media', public: false },
        { id: 'user-avatars', public: false },
      ]);
    });

    test('02. Dev seed contains 3 categories, 2 published + 1 draft course, 7 quiz types, zero fake XP', async () => {
      const cats = await db.query<{ count: string }>(`SELECT count(*) FROM public.categories;`);
      assert.equal(Number(cats.rows[0]?.count), 3);

      const courses = await db.query<{ published: boolean; count: number | string }>(
        `SELECT published, count(*) FROM public.courses GROUP BY published ORDER BY published;`,
      );
      assert.deepEqual(
        courses.rows.map((r) => ({ published: r.published, count: Number(r.count) })),
        [
          { published: false, count: 1 },
          { published: true, count: 2 },
        ],
      );

      const qTypes = await db.query<{ type: string }>(
        `SELECT DISTINCT type FROM public.questions WHERE quiz_id = 'quiz-ai-basics' ORDER BY type;`,
      );
      assert.deepEqual(
        qTypes.rows.map((r) => r.type),
        ['boolean', 'fill', 'image', 'matching', 'multiple', 'ordering', 'single'],
      );

      const xpCount = await db.query<{ count: string }>(`SELECT count(*) FROM public.xp_transactions;`);
      assert.equal(Number(xpCount.rows[0]?.count), 0);

      const totalXp = await db.query<{ sum: string }>(
        `SELECT coalesce(sum(total_xp), 0) AS sum FROM public.user_levels;`,
      );
      assert.equal(Number(totalXp.rows[0]?.sum), 0);

      const fakeInstructors = await db.query<{ count: string }>(
        `SELECT count(*) FROM public.courses
         WHERE (instructor_name IS NOT NULL AND instructor_name <> 'Beün Academy İçerik Ekibi')
            OR instructor_title IS NOT NULL;`,
      );
      assert.equal(Number(fakeInstructors.rows[0]?.count), 0);
    });

    test('03. Turkish normalization (tr-nfc-v1) folds İ->i and I->ı deterministically', async () => {
      const res = await db.query<{ norm: string }>(
        `SELECT public.tr_normalize_text('  İSTANBUL   IŞIK   Şeker  ') AS norm;`,
      );
      assert.equal(res.rows[0]?.norm, 'istanbul ışık şeker');
    });

    /* 2. ANON role negative matrix */
    test('04. anon reads published catalog & course_stats, blocked from unpublished & answer keys', async () => {
      await withRole(db, 'anon', null, async (tx) => {
        const courses = await tx.query<{ id: string }>(`SELECT id FROM public.courses ORDER BY id;`);
        assert.deepEqual(
          courses.rows.map((r) => r.id),
          ['course-ai-101', 'course-rn-201'],
        );

        const stats = await tx.query<{ course_id: string }>(
          `SELECT course_id FROM public.course_stats ORDER BY course_id;`,
        );
        assert.deepEqual(
          stats.rows.map((r) => r.course_id),
          ['course-ai-101', 'course-rn-201'],
        );

        const viewCols = await tx.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'answer_options_view'
           ORDER BY ordinal_position;`,
        );
        assert.deepEqual(
          viewCols.rows.map((r) => r.column_name),
          ['id', 'question_id', 'label', 'position'],
        );

        const hiddenInView = await tx.query<{ count: string }>(
          `SELECT count(*) FROM public.answer_options_view aov
           JOIN public.questions q ON q.id = aov.question_id
           WHERE q.type IN ('fill', 'image') OR q.quiz_id = 'quiz-draft-301';`,
        );
        assert.equal(Number(hiddenInView.rows[0]?.count), 0);
      });

      for (const table of [
        'answer_options',
        'profiles',
        'user_preferences',
        'enrollments',
        'xp_transactions',
        'quiz_attempts',
        'quiz_receipts',
        'notifications',
      ]) {
        await expectError(
          `anon SELECT ${table}`,
          () => withRole(db, 'anon', null, (tx) => tx.query(`SELECT * FROM public.${table};`)),
          ['42501'],
        );
      }
    });

    test('05. anon contact_messages allows anonymous insert only and blocks spoofing or reads', async () => {
      await withRole(db, 'anon', null, async (tx) => {
        await tx.query(
          `INSERT INTO public.contact_messages (name, email, subject, message, profile_id)
           VALUES ('Ziyaretçi', 'anon@example.org', 'Bilgi', 'Merhaba', NULL);`,
        );
      });

      await expectError(
        'anon spoof contact_messages.profile_id',
        () =>
          withRole(db, 'anon', null, (tx) =>
            tx.query(
              `INSERT INTO public.contact_messages (name, email, subject, message, profile_id)
               VALUES ('Spoof', 'spoof@example.org', 'Test', 'Body', $1);`,
              [IDS.studentA],
            ),
          ),
        ['42501'],
      );

      await expectError(
        'anon SELECT contact_messages',
        () => withRole(db, 'anon', null, (tx) => tx.query(`SELECT * FROM public.contact_messages;`)),
        ['42501'],
      );
    });

    /* 3. Student-A privilege escalation & private read/write guardrails */
    test('06. student-a cannot escalate profiles.role on INSERT or UPDATE', async () => {
      // Own profile display_name update succeeds
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const res = await tx.query<{ display_name: string; role: string }>(
          `UPDATE public.profiles SET display_name = 'Öğrenci A Güncel'
           WHERE id = $1 RETURNING display_name, role;`,
          [IDS.studentA],
        );
        assert.equal(res.rows[0]?.display_name, 'Öğrenci A Güncel');
        assert.equal(res.rows[0]?.role, 'user');
      });

      for (const targetRole of ['admin', 'creator', 'moderator']) {
        await expectError(
          `student-a UPDATE profiles.role=${targetRole}`,
          () =>
            withRole(db, 'authenticated', IDS.studentA, (tx) =>
              tx.query(`UPDATE public.profiles SET role = $1 WHERE id = $2;`, [
                targetRole,
                IDS.studentA,
              ]),
            ),
          ['42501'],
        );

        await expectError(
          `student-a INSERT profiles.role=${targetRole}`,
          () =>
            withRole(db, 'authenticated', IDS.studentA, (tx) =>
              tx.query(
                `INSERT INTO public.profiles (id, display_name, role)
                 VALUES ($1, 'Hack', $2)
                 ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role;`,
                [IDS.studentA, targetRole],
              ),
            ),
          ['42501'],
        );
      }
    });

    test('07. student-a cannot read answer_options or write server-authoritative tables', async () => {
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const directOptions = await tx.query(`SELECT * FROM public.answer_options;`);
        assert.equal(directOptions.rows.length, 0, 'student-a must see 0 rows in answer_options');
      });

      await expectError(
        'student-a INSERT answer_options',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `INSERT INTO public.answer_options (id, question_id, label, is_correct, position)
               VALUES ('ao-hack', 'q-single', 'Hack', true, 99);`,
            ),
          ),
        ['42501'],
      );

      for (const stmt of [
        `INSERT INTO public.xp_transactions (profile_id, event_key, amount) VALUES ('${IDS.studentA}', 'hack', 9999);`,
        `UPDATE public.user_levels SET total_xp = 9999, level = 99 WHERE profile_id = '${IDS.studentA}';`,
        `INSERT INTO public.lesson_progress (profile_id, lesson_id, course_id, status) VALUES ('${IDS.studentA}', 'lesson-ai-intro', 'course-ai-101', 'completed');`,
        `INSERT INTO public.course_progress (profile_id, course_id, percent) VALUES ('${IDS.studentA}', 'course-ai-101', 100);`,
        `INSERT INTO public.quiz_attempts (profile_id, quiz_id, status, score, passed) VALUES ('${IDS.studentA}', 'quiz-ai-basics', 'completed', 100, true);`,
        `INSERT INTO public.quiz_receipts (attempt_id, profile_id, quiz_id, quiz_version, client_attempt_id, request_hash, score, max_score, percent, pass_percent, passed) VALUES ('00000000-0000-4000-8000-000000000001', '${IDS.studentA}', 'quiz-ai-basics', 1, 'att-1', 'hash', 100, 100, 100, 70, true);`,
        `INSERT INTO public.mission_progress (profile_id, mission_id, progress, completed) VALUES ('${IDS.studentA}', 'mission-daily-1', 1, true);`,
        `INSERT INTO public.user_achievements (profile_id, achievement_id) VALUES ('${IDS.studentA}', 'ach-first-lesson');`,
        `INSERT INTO public.streak_days (profile_id, day, goal_met) VALUES ('${IDS.studentA}', current_date, true);`,
        `INSERT INTO public.learning_activity (profile_id, type, minutes, xp, day) VALUES ('${IDS.studentA}', 'hack', 60, 500, current_date);`,
        `INSERT INTO public.notifications (profile_id, title) VALUES ('${IDS.studentA}', 'Sahte Bildirim');`,
      ]) {
        await expectError(
          `student-a forbidden direct write: ${stmt.slice(0, 50)}`,
          () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(stmt)),
          ['42501'],
        );
      }
    });

    /* 4. Cross-user isolation: Student A vs Student B */
    test('08. Cross-user isolation blocks student-b from student-a data and spoofing', async () => {
      // Student A enrolls and creates note, calendar event, bookmark, device, search history
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        await tx.query(`SELECT public.enroll_in_course('course-ai-101');`);
        await tx.query(
          `INSERT INTO public.learning_notes (profile_id, lesson_id, body, operation_id)
           VALUES ($1, 'lesson-ai-intro', 'A özel notu', 'op-note-1');`,
          [IDS.studentA],
        );
        await tx.query(
          `INSERT INTO public.learning_events (profile_id, title, starts_at, duration_minutes, tz, operation_id)
           VALUES ($1, 'A çalışma planı', '2026-11-27T10:00:00Z', 45, 'Europe/Istanbul', 'op-cal-1');`,
          [IDS.studentA],
        );
        await tx.query(
          `INSERT INTO public.saved_items (profile_id, item_type, item_id, bookmarked, operation_id)
           VALUES ($1, 'course', 'course-ai-101', true, 'op-bm-1');`,
          [IDS.studentA],
        );
        await tx.query(
          `INSERT INTO public.user_devices (profile_id, push_token, platform)
           VALUES ($1, 'expo-push-token-a', 'android');`,
          [IDS.studentA],
        );
        await tx.query(
          `INSERT INTO public.search_history (profile_id, query, result_count)
           VALUES ($1, 'yapay zeka', 2);`,
          [IDS.studentA],
        );
      });

      // Seed a notification for student A via service_role
      await withRole(db, 'service_role', null, async (tx) => {
        await tx.query(
          `INSERT INTO public.notifications (profile_id, title, body, kind, screen_route)
           VALUES ($1, 'Hoş Geldin', 'İlk dersin hazır', 'system', '/courses/course-ai-101');`,
          [IDS.studentA],
        );
      });

      // Student B sees 0 rows of Student A across all personal/learning tables
      await withRole(db, 'authenticated', IDS.studentB, async (tx) => {
        for (const tbl of [
          'profiles',
          'user_preferences',
          'enrollments',
          'lesson_progress',
          'course_progress',
          'learning_notes',
          'learning_events',
          'saved_items',
          'notifications',
          'user_devices',
          'search_history',
        ]) {
          const idCol = tbl === 'profiles' ? 'id' : 'profile_id';
          const res = await tx.query(
            `SELECT * FROM public.${tbl} WHERE ${idCol} = $1;`,
            [IDS.studentA],
          );
          assert.equal(res.rows.length, 0, `student-b leaked rows from ${tbl}`);
        }

        const upd = await tx.query(
          `UPDATE public.learning_notes SET body = 'Hijack' WHERE profile_id = $1 RETURNING id;`,
          [IDS.studentA],
        );
        assert.equal(upd.rows.length, 0);
      });

      // Student B cannot insert rows claiming Student A's profile_id
      await expectError(
        'student-b spoof learning_notes.profile_id',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(
              `INSERT INTO public.learning_notes (profile_id, lesson_id, body)
               VALUES ($1, 'lesson-ai-intro', 'Spoof');`,
              [IDS.studentA],
            ),
          ),
        ['42501'],
      );

      await expectError(
        'student-b spoof contact_messages.profile_id',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(
              `INSERT INTO public.contact_messages (name, email, subject, message, profile_id)
               VALUES ('B', 'b@beun.test', 'Sub', 'Msg', $1);`,
              [IDS.studentA],
            ),
          ),
        ['42501'],
      );
    });

    /* 5. RPCs & Streak cross-user leak guard */
    test('09. D1 RPCs enforce enrollment, video!=completion, and caller-checked streaks', async () => {
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const started = await tx.query<{ status: string }>(
          `SELECT status FROM public.mark_lesson_started('lesson-ai-intro');`,
        );
        assert.equal(started.rows[0]?.status, 'in_progress');

        const vid = await tx.query<{ status: string; position_seconds: number; revision: number }>(
          `SELECT status, position_seconds, revision FROM public.save_video_position('lesson-ai-intro', 42, '{"speed":1.25}'::jsonb);`,
        );
        assert.equal(vid.rows[0]?.status, 'in_progress');
        assert.equal(vid.rows[0]?.position_seconds, 42);
        assert.ok((vid.rows[0]?.revision ?? 0) >= 2);

        const ownStreak = await tx.query<{ current_streak: number; longest_streak: number }>(
          `SELECT public.current_streak($1) AS current_streak, public.longest_streak($1) AS longest_streak;`,
          [IDS.studentA],
        );
        assert.equal(ownStreak.rows[0]?.current_streak, 0);
        assert.equal(ownStreak.rows[0]?.longest_streak, 0);
      });

      // Cannot enroll in unpublished course
      await expectError(
        'student-a enroll unpublished course',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(`SELECT public.enroll_in_course('course-draft-301');`),
          ),
        ['P0002'],
      );

      // Student B cannot start lesson without enrollment
      await expectError(
        'student-b mark_lesson_started without enrollment',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(`SELECT public.mark_lesson_started('lesson-ai-intro');`),
          ),
        ['42501'],
      );

      // Student A cannot query Student B streak
      await expectError(
        'student-a cross-user current_streak(student-b)',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(`SELECT public.current_streak($1);`, [IDS.studentB]),
          ),
        ['42501'],
      );

      await expectError(
        'student-a cross-user longest_streak(student-b)',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(`SELECT public.longest_streak($1);`, [IDS.studentB]),
          ),
        ['42501'],
      );
    });

    /* 6. Storage bucket & object RLS tests */
    test('10. Storage RLS isolates user-avatars, lesson-media entitlement, and course-covers writes', async () => {
      // anon: reads course-covers, sees 0 rows in user-avatars & lesson-media
      await withRole(db, 'anon', null, async (tx) => {
        const covers = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'course-covers';`);
        assert.equal(covers.rows.length, 1);

        const avatars = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'user-avatars';`);
        assert.equal(avatars.rows.length, 0);

        const media = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'lesson-media';`);
        assert.equal(media.rows.length, 0);
      });

      // student-a: reads own avatar & enrolled course-ai-101 media; blocked from student-b avatar & un-enrolled course-rn-201 media
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const avatars = await tx.query<{ name: string }>(
          `SELECT name FROM storage.objects WHERE bucket_id = 'user-avatars';`,
        );
        assert.deepEqual(
          avatars.rows.map((r) => r.name),
          [`${IDS.studentA}/avatar.png`],
        );

        const media = await tx.query<{ name: string }>(
          `SELECT name FROM storage.objects WHERE bucket_id = 'lesson-media';`,
        );
        assert.deepEqual(
          media.rows.map((r) => r.name),
          ['course-ai-101/lesson-ai-intro/guide.pdf'],
        );

        await tx.query(
          `INSERT INTO storage.objects (bucket_id, name, owner)
           VALUES ('user-avatars', $1, $2);`,
          [`${IDS.studentA}/avatar-v2.png`, IDS.studentA],
        );
      });

      // student-a cannot upload to student-b folder, course-covers, or lesson-media
      await expectError(
        'student-a upload into student-b avatar folder',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('user-avatars', $1, $2);`,
              [`${IDS.studentB}/pwn.png`, IDS.studentA],
            ),
          ),
        ['42501'],
      );

      await expectError(
        'student-a upload into course-covers',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('course-covers', 'course-ai-101/hack.webp', $1);`,
              [IDS.studentA],
            ),
          ),
        ['42501'],
      );

      await expectError(
        'student-a upload into lesson-media',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('lesson-media', 'course-ai-101/hack.pdf', $1);`,
              [IDS.studentA],
            ),
          ),
        ['42501'],
      );
    });

    /* 7. Admin authorization & screen_route / receipt constraints */
    test('11. Admin manages unpublished courses, answer_options, contact_messages, and storage', async () => {
      await withRole(db, 'authenticated', IDS.admin, async (tx) => {
        const draft = await tx.query<{ id: string }>(
          `SELECT id FROM public.courses WHERE id = 'course-draft-301';`,
        );
        assert.equal(draft.rows.length, 1);

        const keys = await tx.query<{ count: string }>(
          `SELECT count(*) FROM public.answer_options;`,
        );
        assert.ok(Number(keys.rows[0]?.count) > 0);

        const msgs = await tx.query<{ count: string }>(
          `SELECT count(*) FROM public.contact_messages;`,
        );
        assert.ok(Number(msgs.rows[0]?.count) >= 1);

        await tx.query(
          `INSERT INTO storage.objects (bucket_id, name, owner)
           VALUES ('course-covers', 'course-draft-301/cover.webp', $1);`,
          [IDS.admin],
        );

        const streakA = await tx.query<{ current_streak: number }>(
          `SELECT public.current_streak($1) AS current_streak;`,
          [IDS.studentA],
        );
        assert.equal(streakA.rows[0]?.current_streak, 0);
      });
    });

    test('12. Receipt uniqueness (profile_id, client_attempt_id) and notification route safety', async () => {
      await expectError(
        'notifications backslash redirect bypass',
        () =>
          withRole(db, 'service_role', null, (tx) =>
            tx.query(
              `INSERT INTO public.notifications (profile_id, title, screen_route)
               VALUES ($1, 'Bad', '/\\evil.com');`,
              [IDS.studentA],
            ),
          ),
        ['23514'],
      );

      await db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO public.quiz_attempts (id, profile_id, quiz_id, quiz_version, client_attempt_id, request_hash, status, score, max_score, percent, passed)
           VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', $1, 'quiz-ai-basics', 1, 'attempt-key-1', 'hash-1', 'completed', 70, 70, 100, true);`,
          [IDS.studentA],
        );
        await tx.query(
          `INSERT INTO public.quiz_receipts (attempt_id, profile_id, quiz_id, quiz_version, client_attempt_id, request_hash, score, max_score, percent, pass_percent, passed)
           VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', $1, 'quiz-ai-basics', 1, 'attempt-key-1', 'hash-1', 70, 70, 100, 70, true);`,
          [IDS.studentA],
        );

        let dupCaught = false;
        try {
          await tx.query(
            `INSERT INTO public.quiz_receipts (attempt_id, profile_id, quiz_id, quiz_version, client_attempt_id, request_hash, score, max_score, percent, pass_percent, passed)
             VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', $1, 'quiz-ai-basics', 1, 'attempt-key-1', 'hash-2', 70, 70, 100, 70, true);`,
            [IDS.studentA],
          );
        } catch (err) {
          dupCaught = (err as { code?: string }).code === '23505';
        }
        assert.equal(dupCaught, true, 'Duplicate (profile_id, client_attempt_id) must raise 23505');
        await tx.rollback();
      });
    });

    /* 8. EXPLAIN index verification */
    test('13. EXPLAIN verifies targeted indexes for all critical access patterns', async () => {
      const explainQueries: { label: string; sql: string; expectedIndex: string }[] = [
        {
          label: 'catalog published + category',
          sql: `SELECT id, title FROM public.courses WHERE published = true AND category_id = 'cat-ai' ORDER BY created_at DESC LIMIT 20;`,
          expectedIndex: 'idx_courses_published_category_created',
        },
        {
          label: 'catalog GIN full-text search',
          sql: `SELECT id FROM public.courses WHERE published = true AND search_vector @@ to_tsquery('simple', 'yapay');`,
          expectedIndex: 'idx_courses_search_vector_gin',
        },
        {
          label: 'enrollments by profile',
          sql: `SELECT course_id FROM public.enrollments WHERE profile_id = '${IDS.studentA}' ORDER BY enrolled_at DESC LIMIT 20;`,
          expectedIndex: 'idx_enrollments_profile_enrolled',
        },
        {
          label: 'lesson_progress by profile + course',
          sql: `SELECT lesson_id, status FROM public.lesson_progress WHERE profile_id = '${IDS.studentA}' AND course_id = 'course-ai-101';`,
          expectedIndex: 'idx_lesson_progress_profile_course',
        },
        {
          label: 'quiz_receipts by profile + client_attempt_id',
          sql: `SELECT id FROM public.quiz_receipts WHERE profile_id = '${IDS.studentA}' AND client_attempt_id = 'attempt-key-1';`,
          expectedIndex: 'idx_quiz_receipts_profile_attempt',
        },
        {
          label: 'xp_transactions by profile + created_at',
          sql: `SELECT id, amount FROM public.xp_transactions WHERE profile_id = '${IDS.studentA}' ORDER BY created_at DESC LIMIT 20;`,
          expectedIndex: 'idx_xp_transactions_profile_created',
        },
        {
          label: 'learning_events by profile + starts_at (active)',
          sql: `SELECT id, title FROM public.learning_events WHERE profile_id = '${IDS.studentA}' AND deleted_at IS NULL AND starts_at >= '2026-11-01T00:00:00Z' ORDER BY starts_at;`,
          expectedIndex: 'idx_learning_events_profile_starts',
        },
        {
          label: 'notifications by profile + read + created_at',
          sql: `SELECT id, title FROM public.notifications WHERE profile_id = '${IDS.studentA}' AND read = false ORDER BY created_at DESC LIMIT 20;`,
          expectedIndex: 'idx_notifications_profile_read',
        },
        {
          label: 'saved_items by profile + item',
          sql: `SELECT id, bookmarked FROM public.saved_items WHERE profile_id = '${IDS.studentA}' AND item_type = 'course' AND item_id = 'course-ai-101';`,
          expectedIndex: 'idx_saved_items_profile_item',
        },
        {
          label: 'learning_notes by profile + lesson (active)',
          sql: `SELECT id, body FROM public.learning_notes WHERE profile_id = '${IDS.studentA}' AND lesson_id = 'lesson-ai-intro' AND deleted_at IS NULL ORDER BY updated_at DESC;`,
          expectedIndex: 'idx_learning_notes_profile_lesson',
        },
      ];

      await db.transaction(async (tx) => {
        // Seed representative synthetic fixture rows inside rolled-back tx so planner picks real index plans
        await tx.exec(`
          INSERT INTO public.courses (id, slug, category_id, title, subtitle, description, published)
          SELECT
            'fx-course-' || g,
            'fx-course-' || g,
            CASE WHEN g % 3 = 0 THEN 'cat-ai' WHEN g % 3 = 1 THEN 'cat-mobile' ELSE 'cat-security' END,
            'Sentetik Kurs ' || g,
            'Alt Başlık',
            'Açıklama metni örnek ders',
            true
          FROM generate_series(1, 2000) AS g;
        `);
        await tx.exec(`ANALYZE public.courses;`);
        await tx.exec(`SET LOCAL enable_seqscan = off;`);
        for (const item of explainQueries) {
          const res = await tx.query<{ 'QUERY PLAN': string }>(`EXPLAIN ${item.sql}`);
          const planText = res.rows.map((r) => r['QUERY PLAN']).join('\n');
          assert.ok(
            planText.includes(item.expectedIndex),
            `EXPLAIN [${item.label}] did not use ${item.expectedIndex}.\nPlan:\n${planText}`,
          );
          console.log(`[EXPLAIN OK] ${item.label} -> ${item.expectedIndex}`);
        }
        await tx.rollback();
      });
    });

    test('14. Content downloads entitlement, sync fields, and migration/seed idempotency', async () => {
      // student-a enrolled in course-ai-101 -> content_downloads allowed; course-rn-201 -> denied (42501)
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const res = await tx.query<{ status: string }>(
          `INSERT INTO public.content_downloads (profile_id, course_id, lesson_id, asset_id, content_version, status)
           VALUES ($1, 'course-ai-101', 'lesson-ai-intro', '77777777-7777-4777-8777-777777777701', 1, 'downloaded')
           RETURNING status;`,
          [IDS.studentA],
        );
        assert.equal(res.rows[0]?.status, 'downloaded');
      });

      await expectError(
        'student-a content_downloads without enrollment in course-rn-201',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `INSERT INTO public.content_downloads (profile_id, course_id, lesson_id, asset_id, content_version, status)
               VALUES ($1, 'course-rn-201', 'lesson-rn-intro', '77777777-7777-4777-8777-777777777702', 1, 'downloaded');`,
              [IDS.studentA],
            ),
          ),
        ['42501'],
      );

      // Later migrations are applied once by migration history, not replayed blindly.
      const videoBefore = await db.query<{ id: string }>(
        `INSERT INTO public.lesson_video_versions
          (lesson_id, version, registration_id, registration_hash, storage_object_id,
           object_path, storage_updated_at, sha256, byte_size, duration_ms)
         VALUES ('lesson-ai-intro', 1, 'a1000000-0000-4000-8000-000000000001', repeat('a', 64),
           'a2000000-0000-4000-8000-000000000001', 'fixture/video.mp4', now(),
           repeat('b', 64), 1, 1) RETURNING id;`,
      );
      await db.exec(fs.readFileSync(SEED_FILE, 'utf8'));

      const videoAfter = await db.query<{ id: string }>(
        'SELECT id FROM public.lesson_video_versions WHERE id = $1;', [videoBefore.rows[0]?.id],
      );
      assert.equal(videoAfter.rows[0]?.id, videoBefore.rows[0]?.id);

      const coursesAfter = await db.query<{ count: number | string }>(
        `SELECT count(*) FROM public.courses;`,
      );
      assert.equal(Number(coursesAfter.rows[0]?.count), 3);
    });

    let passed = 0;
    for (const tc of tests) {
      await tc.run();
      passed++;
      console.log(`PASS: ${tc.name}`);
    }
    console.log(`\nALL D1 DB TESTS PASSED (${passed}/${tests.length})`);
  } finally {
    await db.close();
  }

  const d2Passed = await runD2TransactionTests();
  const d4Passed = await runD4CompatibilitySecurityTests();
  console.log(
    `\nTOTAL DB SUITE PASSED (D1=${tests.length}, D2=${d2Passed}, D4=${d4Passed}, total=${tests.length + d2Passed + d4Passed})`,
  );
}

main().catch((err) => {
  console.error('DB TEST SUITE FAILED:', err);
  process.exit(1);
});
