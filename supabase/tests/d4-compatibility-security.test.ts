import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PGlite, type Transaction } from '@electric-sql/pglite';

const ROOT_DIR = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(ROOT_DIR, 'supabase', 'migrations');
const SEED_FILE = path.join(ROOT_DIR, 'supabase', 'seed', 'dev_seed.sql');
const CATALOG_5_SEED_FILE = path.join(ROOT_DIR, 'supabase', 'seed', 'catalog_5_courses.sql');

const IDS = {
  studentA: '11111111-1111-4111-8111-111111111111',
  studentB: '22222222-2222-4222-8222-222222222222',
  admin: '99999999-9999-4999-8999-999999999999',
} as const;

const EXPECTED_37_TABLES = [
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
  'lesson_video_versions',
] as const;

// Parent-before-child topological order for logical backup/restore verification
const RESTORE_TABLE_ORDER = [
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
  'enrollments',
  'lesson_progress',
  'course_progress',
  'quiz_attempts',
  'quiz_answers',
  'quiz_receipts',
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
  'lesson_video_versions',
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

// Minimal faithful legacy AXON Academy Web baseline (0001_schema + 0006_contact shapes)
// used to prove additive non-destructive upgrade preserves existing users, attempts & XP.
const LEGACY_AXON_WEB_BASELINE_SQL = `
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  display_name text,
  username text UNIQUE,
  avatar_id text,
  avatar_url text,
  bio text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  onboarding_completed boolean NOT NULL DEFAULT false,
  onboarding_step integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.user_preferences (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  theme_preference text NOT NULL DEFAULT 'system',
  language text NOT NULL DEFAULT 'tr',
  daily_goal_minutes integer NOT NULL DEFAULT 20,
  level text,
  interests_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  reminder_time text,
  reminders_enabled boolean NOT NULL DEFAULT true,
  notify_course_updates boolean NOT NULL DEFAULT true,
  notify_achievements boolean NOT NULL DEFAULT true,
  notify_missions boolean NOT NULL DEFAULT true,
  notify_weekly_summary boolean NOT NULL DEFAULT false,
  reduce_motion boolean NOT NULL DEFAULT false,
  font_scale numeric NOT NULL DEFAULT 1,
  high_contrast boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.categories (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  accent text,
  artwork_key text,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.courses (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  category_id text REFERENCES public.categories (id) ON DELETE SET NULL,
  title text NOT NULL,
  subtitle text,
  description text,
  cover_key text,
  difficulty text NOT NULL DEFAULT 'beginner',
  language text NOT NULL DEFAULT 'tr',
  estimated_minutes integer NOT NULL DEFAULT 0,
  outcomes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  prerequisites_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  skills_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_audience text,
  instructor_name text,
  instructor_title text,
  published boolean NOT NULL DEFAULT false,
  content_version integer NOT NULL DEFAULT 1,
  search_vector tsvector,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.learning_paths (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  cover_key text,
  objectives_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  completion_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  estimated_minutes integer NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.learning_path_courses (
  learning_path_id text NOT NULL REFERENCES public.learning_paths (id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses (id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  PRIMARY KEY (learning_path_id, course_id)
);

CREATE TABLE public.course_modules (
  id text PRIMARY KEY,
  course_id text NOT NULL REFERENCES public.courses (id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  position integer NOT NULL DEFAULT 0,
  completion_requirement text NOT NULL DEFAULT 'all_lessons',
  UNIQUE (course_id, position)
);

CREATE TABLE public.lessons (
  id text PRIMARY KEY,
  module_id text NOT NULL REFERENCES public.course_modules (id) ON DELETE CASCADE,
  title text NOT NULL,
  type text NOT NULL DEFAULT 'reading',
  estimated_minutes integer NOT NULL DEFAULT 0,
  objective text,
  blocks_version integer NOT NULL DEFAULT 1,
  completion_rule text NOT NULL DEFAULT 'view' CHECK (completion_rule IN ('view', 'quiz_pass')),
  preview boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  xp_reward integer NOT NULL DEFAULT 20,
  UNIQUE (module_id, position)
);

CREATE TABLE public.lesson_blocks (
  id text PRIMARY KEY,
  lesson_id text NOT NULL REFERENCES public.lessons (id) ON DELETE CASCADE,
  type text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (lesson_id, position)
);

CREATE TABLE public.lesson_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id text NOT NULL REFERENCES public.lessons (id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'link',
  uri text NOT NULL,
  bytes bigint,
  checksum text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.quizzes (
  id text PRIMARY KEY,
  lesson_id text NOT NULL REFERENCES public.lessons (id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses (id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  question_count integer NOT NULL DEFAULT 0,
  time_limit_seconds integer,
  pass_percent integer NOT NULL DEFAULT 70,
  xp_reward integer NOT NULL DEFAULT 25,
  position integer NOT NULL DEFAULT 0
);

CREATE TABLE public.questions (
  id text PRIMARY KEY,
  quiz_id text NOT NULL REFERENCES public.quizzes (id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'single',
  prompt text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation text,
  points integer NOT NULL DEFAULT 1,
  position integer NOT NULL DEFAULT 0
);

CREATE TABLE public.answer_options (
  id text PRIMARY KEY,
  question_id text NOT NULL REFERENCES public.questions (id) ON DELETE CASCADE,
  label text NOT NULL,
  is_correct boolean NOT NULL DEFAULT false,
  match_key text,
  position integer NOT NULL DEFAULT 0
);

CREATE TABLE public.quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  quiz_id text NOT NULL REFERENCES public.quizzes (id) ON DELETE CASCADE,
  lesson_id text,
  status text NOT NULL DEFAULT 'in_progress',
  score integer NOT NULL DEFAULT 0,
  max_score integer NOT NULL DEFAULT 0,
  percent integer NOT NULL DEFAULT 0,
  passed boolean NOT NULL DEFAULT false,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE public.quiz_answers (
  attempt_id uuid NOT NULL REFERENCES public.quiz_attempts (id) ON DELETE CASCADE,
  question_id text NOT NULL,
  response_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_correct boolean NOT NULL DEFAULT false,
  points_awarded integer NOT NULL DEFAULT 0,
  PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses (id) ON DELETE CASCADE,
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (profile_id, course_id)
);

CREATE TABLE public.lesson_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  lesson_id text NOT NULL REFERENCES public.lessons (id) ON DELETE CASCADE,
  course_id text NOT NULL,
  status text NOT NULL DEFAULT 'not_started',
  progress_percent integer NOT NULL DEFAULT 0,
  position_seconds integer NOT NULL DEFAULT 0,
  started_at timestamptz,
  completed_at timestamptz,
  last_position_json jsonb,
  UNIQUE (profile_id, lesson_id)
);

CREATE TABLE public.course_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses (id) ON DELETE CASCADE,
  percent integer NOT NULL DEFAULT 0,
  completed_lessons integer NOT NULL DEFAULT 0,
  total_lessons integer NOT NULL DEFAULT 0,
  completed_modules integer NOT NULL DEFAULT 0,
  total_modules integer NOT NULL DEFAULT 0,
  last_lesson_id text,
  last_activity_at timestamptz,
  completed_at timestamptz,
  UNIQUE (profile_id, course_id)
);

CREATE TABLE public.saved_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  item_type text NOT NULL DEFAULT 'course',
  item_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, item_type, item_id)
);

CREATE TABLE public.learning_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  lesson_id text NOT NULL REFERENCES public.lessons (id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.learning_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  title text NOT NULL,
  notes text,
  course_id text,
  lesson_id text,
  starts_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 30,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'completed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.xp_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  event_key text NOT NULL,
  amount integer NOT NULL,
  reason text,
  course_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, event_key)
);

CREATE TABLE public.user_levels (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  level integer NOT NULL DEFAULT 1,
  total_xp integer NOT NULL DEFAULT 0,
  title text NOT NULL DEFAULT 'Başlangıç',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.missions (
  id text PRIMARY KEY,
  key text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  type text NOT NULL,
  target integer NOT NULL DEFAULT 1,
  xp_reward integer NOT NULL DEFAULT 10,
  icon text,
  active boolean NOT NULL DEFAULT true,
  period text NOT NULL DEFAULT 'daily',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.mission_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  mission_id text NOT NULL REFERENCES public.missions (id) ON DELETE CASCADE,
  progress integer NOT NULL DEFAULT 0,
  completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  UNIQUE (profile_id, mission_id)
);

CREATE TABLE public.achievements (
  id text PRIMARY KEY,
  key text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  icon text,
  condition_type text NOT NULL,
  condition_target integer NOT NULL DEFAULT 1,
  xp_reward integer NOT NULL DEFAULT 0,
  tier text NOT NULL DEFAULT 'bronze'
);

CREATE TABLE public.user_achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  achievement_id text NOT NULL REFERENCES public.achievements (id) ON DELETE CASCADE,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, achievement_id)
);

CREATE TABLE public.streak_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  day date NOT NULL,
  minutes integer NOT NULL DEFAULT 0,
  lessons_completed integer NOT NULL DEFAULT 0,
  xp_earned integer NOT NULL DEFAULT 0,
  goal_met boolean NOT NULL DEFAULT false,
  UNIQUE (profile_id, day)
);

CREATE TABLE public.learning_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  course_id text,
  lesson_id text,
  type text NOT NULL,
  minutes integer NOT NULL DEFAULT 0,
  xp integer NOT NULL DEFAULT 0,
  day date NOT NULL DEFAULT current_date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  title text NOT NULL,
  body text,
  kind text NOT NULL DEFAULT 'system',
  screen_route text,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE TABLE public.search_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  query text NOT NULL,
  result_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  subject text,
  message text NOT NULL,
  profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
`;

type RoleKind = 'anon' | 'authenticated' | 'service_role';

function getMigrationFiles(): string[] {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();
}

async function applyAllMigrations(db: PGlite): Promise<string[]> {
  const files = getMigrationFiles();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    await db.exec(sql);
  }
  return files;
}

async function withRole<T>(
  db: PGlite,
  role: RoleKind,
  userId: string | null,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  // Explicit transaction control: PGlite's callback transaction can leave a floating
  // rejection after an expected RAISE, which escapes the test's try/catch. Awaiting
  // BEGIN/COMMIT/ROLLBACK here keeps expected failures fully contained.
  await db.exec('BEGIN');
  try {
    await db.exec(`SET LOCAL ROLE ${role};`);
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true);`, [userId ?? '']);
    await db.query(`SELECT set_config('request.jwt.claim.role', $1, true);`, [role]);
    const result = await fn(db as unknown as Transaction);
    await db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      await db.exec('ROLLBACK');
    } catch {
      // A server-side abort may already have reset the transaction state.
    }
    throw error;
  }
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

function canonicalizeValue(val: unknown): unknown {
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (Array.isArray(val)) {
    return val.map(canonicalizeValue);
  }
  if (val !== null && typeof val === 'object') {
    const record = val as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = canonicalizeValue(record[key]);
    }
    return sorted;
  }
  return val;
}

function sha256Text(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

interface TableBackup {
  table: string;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  checksum: string;
}

async function snapshotDatabase(db: PGlite): Promise<{
  authUsers: TableBackup;
  publicTables: TableBackup[];
  storageObjects: TableBackup;
  manifestChecksum: string;
}> {
  const captureTable = async (schema: string, table: string): Promise<TableBackup> => {
    const colRes = await db.query<{ column_name: string }>(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2
       ORDER BY ordinal_position;`,
      [schema, table],
    );
    const columns = colRes.rows.map((r) => r.column_name);
    const rowRes = await db.query<Record<string, unknown>>(
      `SELECT * FROM ${schema}.${table};`,
    );
    const normalizedRows = rowRes.rows
      .map((row) => canonicalizeValue(row) as Record<string, unknown>)
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const checksum = sha256Text(JSON.stringify(normalizedRows));
    return {
      table: `${schema}.${table}`,
      columns,
      rows: normalizedRows,
      rowCount: normalizedRows.length,
      checksum,
    };
  };

  const authUsers = await captureTable('auth', 'users');
  const publicTables: TableBackup[] = [];
  for (const table of RESTORE_TABLE_ORDER) {
    publicTables.push(await captureTable('public', table));
  }
  const storageObjects = await captureTable('storage', 'objects');

  const manifestPayload = {
    authUsers: { rowCount: authUsers.rowCount, checksum: authUsers.checksum },
    publicTables: publicTables.map((t) => ({
      table: t.table,
      rowCount: t.rowCount,
      checksum: t.checksum,
    })),
    storageObjects: { rowCount: storageObjects.rowCount, checksum: storageObjects.checksum },
  };
  const manifestChecksum = sha256Text(JSON.stringify(manifestPayload));

  return { authUsers, publicTables, storageObjects, manifestChecksum };
}

async function restoreTableRows(db: PGlite, backup: TableBackup): Promise<void> {
  if (backup.rows.length === 0) return;

  const colList = backup.columns.map((c) => `"${c}"`).join(', ');
  for (const row of backup.rows) {
    const values = backup.columns.map((col) => {
      const val = row[col];
      if (val !== null && typeof val === 'object') {
        return JSON.stringify(val);
      }
      return val;
    });
    const placeholders = backup.columns.map((_, idx) => `$${idx + 1}`).join(', ');
    await db.query(
      `INSERT INTO ${backup.table} (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING;`,
      values,
    );
  }
}

function collectFiles(dir: string, extensions: readonly string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '.git' ||
      entry.name === '.expo' ||
      entry.name === 'dist' ||
      entry.name === 'coverage'
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, extensions));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

interface TestCase {
  name: string;
  run: () => Promise<void>;
}

export async function runD4CompatibilitySecurityTests(): Promise<number> {
  const tests: TestCase[] = [];
  const test = (name: string, run: () => Promise<void>) => {
    tests.push({ name, run });
  };

  /* 1. Shared Web Backward Compatibility (all 6 legacy RPCs, views & schemas) */
  test('D4-01. Shared Web backward compatibility (6 legacy RPCs, views, nullable contact subject, learning_paths)', async () => {
    const db = new PGlite();
    try {
      await db.exec(SUPABASE_STUB_SQL);
      const migrations = await applyAllMigrations(db);
      assert.ok(
        migrations.includes('0007_d4_security_patch.sql'),
        'Expected additive 0007_d4_security_patch.sql migration for shared Web RPCs & hardening',
      );
      assert.ok(
        migrations.includes('0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql'),
        'Expected additive 0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql migration',
      );
      await db.exec(fs.readFileSync(SEED_FILE, 'utf8'));

      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data)
         VALUES
           ($1, 'student-a@beun.test', '{"display_name":"Öğrenci A"}'::jsonb),
           ($2, 'student-b@beun.test', '{"display_name":"Öğrenci B"}'::jsonb),
           ($3, 'admin@beun.test', '{"display_name":"Yönetici"}'::jsonb)
         ON CONFLICT (id) DO NOTHING;`,
        [IDS.studentA, IDS.studentB, IDS.admin],
      );
      await db.query(`UPDATE public.profiles SET role = 'admin' WHERE id = $1;`, [IDS.admin]);

      // Verify exact view signatures expected by Web queries.ts
      const aovCols = await db.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'answer_options_view'
         ORDER BY ordinal_position;`,
      );
      assert.deepEqual(
        aovCols.rows.map((r) => r.column_name),
        ['id', 'question_id', 'label', 'position'],
      );

      const csCols = await db.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'course_stats'
         ORDER BY ordinal_position;`,
      );
      assert.deepEqual(
        csCols.rows.map((r) => r.column_name),
        ['course_id', 'module_count', 'lesson_count', 'lesson_minutes'],
      );

      const lpCols = await db.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'learning_paths'
           AND column_name IN ('cover_key', 'estimated_minutes')
         ORDER BY column_name;`,
      );
      assert.deepEqual(
        lpCols.rows.map((r) => r.column_name),
        ['cover_key', 'estimated_minutes'],
      );

      // Verify Web contact_messages insert with NULL subject succeeds for anon
      await withRole(db, 'anon', null, async (tx) => {
        await tx.query(
          `INSERT INTO public.contact_messages (name, email, subject, message, profile_id)
           VALUES ('Web Ziyaretçi', 'web@example.org', NULL, 'Konusuz mesaj testi.', NULL);`,
        );
      });

      // Verify all 6 legacy Web RPCs under authenticated student-a
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        // 1) enroll_in_course
        const enroll = await tx.query<{ course_id: string }>(
          `SELECT course_id FROM public.enroll_in_course('course-ai-101');`,
        );
        assert.equal(enroll.rows[0]?.course_id, 'course-ai-101');

        // 2) mark_lesson_started
        const started = await tx.query<{ status: string }>(
          `SELECT status FROM public.mark_lesson_started('lesson-ai-intro');`,
        );
        assert.equal(started.rows[0]?.status, 'in_progress');

        // 3) save_video_position
        const video = await tx.query<{ position_seconds: number }>(
          `SELECT position_seconds FROM public.save_video_position('lesson-ai-intro', 55, '{"speed":1}'::jsonb);`,
        );
        assert.equal(video.rows[0]?.position_seconds, 55);

        // 4) complete_lesson -> flat snake_case shape expected by Web completeLessonAction
        const comp = await tx.query<{
          complete_lesson: {
            percent: number;
            completed_lessons: number;
            total_lessons: number;
            completed_modules: number;
            total_modules: number;
            course_completed: boolean;
            xp_awarded: number;
            course_xp_awarded: number;
            already_completed: boolean;
            streak: number;
          };
        }>(`SELECT public.complete_lesson('lesson-ai-intro');`);
        const compData = comp.rows[0]?.complete_lesson;
        assert.ok(compData, 'complete_lesson must return JSON payload');
        assert.equal(typeof compData.percent, 'number');
        assert.equal(compData.completed_lessons, 1);
        assert.equal(compData.total_lessons, 2);
        assert.equal(compData.xp_awarded, 15);
        assert.equal(compData.already_completed, false);
        assert.equal(compData.course_completed, false);

        // 5) record_study_minutes
        const study = await tx.query<{
          record_study_minutes: {
            today_minutes: number;
            goal_minutes: number;
            goal_met: boolean;
            streak: number;
          };
        }>(`SELECT public.record_study_minutes(20);`);
        const studyData = study.rows[0]?.record_study_minutes;
        assert.ok(studyData, 'record_study_minutes must return JSON payload');
        assert.ok(studyData.today_minutes >= 20);
        assert.equal(studyData.goal_met, true);
        assert.ok(studyData.streak >= 1);

        // 6) submit_quiz with legacy Web answers payload (strings, arrays, maps)
        const legacyQuizAnswers = {
          'q-single': 'ao-single-1',
          'q-multiple': ['ao-mult-1', 'ao-mult-2'],
          'q-boolean': 'ao-bool-1',
          'q-fill': 'İSTANBUL',
          'q-ordering': ['ao-ord-1', 'ao-ord-2', 'ao-ord-3'],
          'q-matching': {
            'ao-match-1': 'Sayısal dizi temsili',
            'ao-match-2': 'Metin alt birimi',
            'ao-match-3': 'Bağlam penceresi',
          },
          'q-image': 'reg-hidden',
        };
        const quizRes = await tx.query<{
          submit_quiz: {
            attempt_id: string;
            quiz_id: string;
            score: number;
            max_score: number;
            percent: number;
            passed: boolean;
            pass_percent: number;
            xp_awarded: number;
            results: { question_id: string; correct: boolean; points: number }[];
          };
        }>(`SELECT public.submit_quiz('quiz-ai-basics', $1::jsonb);`, [
          JSON.stringify(legacyQuizAnswers),
        ]);
        const qr = quizRes.rows[0]?.submit_quiz;
        assert.ok(qr?.attempt_id);
        assert.equal(qr.quiz_id, 'quiz-ai-basics');
        assert.equal(qr.passed, true);
        assert.equal(qr.score, qr.max_score);
        assert.equal(qr.percent, 100);
        assert.equal(qr.xp_awarded, 50);
        assert.equal(qr.results.length, 7);
        assert.ok(qr.results.every((r) => r.correct));

        // Legacy submit_quiz MUST also unlock ach-quiz-master in the same transaction
        const legacyAch = await tx.query<{ achievement_id: string }>(
          `SELECT achievement_id FROM public.user_achievements
           WHERE profile_id = $1 AND achievement_id = 'ach-quiz-master';`,
          [IDS.studentA],
        );
        assert.equal(
          legacyAch.rows.length,
          1,
          'legacy submit_quiz must unlock ach-quiz-master in the same transaction',
        );

        // Cross-client XP anti-farming: calling submit_quiz_verified after legacy submit_quiz gives 0 duplicate quiz XP
        const canonicalAnswers = {
          'q-single': { type: 'single', selectedOptionId: 'ao-single-1' },
          'q-multiple': { type: 'multiple', selectedOptionIds: ['ao-mult-1', 'ao-mult-2'] },
          'q-boolean': { type: 'boolean', selectedOptionId: 'ao-bool-1' },
          'q-fill': { type: 'fill', text: 'istanbul' },
          'q-ordering': { type: 'ordering', orderedOptionIds: ['ao-ord-1', 'ao-ord-2', 'ao-ord-3'] },
          'q-matching': {
            type: 'matching',
            pairs: {
              'ao-match-1': 'Sayısal dizi temsili',
              'ao-match-2': 'Metin alt birimi',
              'ao-match-3': 'Bağlam penceresi',
            },
          },
          'q-image': { type: 'image', selection: { kind: 'region', regionId: 'reg-hidden' } },
        };
        const v2Res = await tx.query<{
          submit_quiz_verified: { status: string; receipt: { xpAwarded: number; passed: boolean } };
        }>(`SELECT public.submit_quiz_verified('quiz-ai-basics', 1, 'att-mobile-after-web', $1, $2::jsonb);`, [
          sha256Text(JSON.stringify(canonicalAnswers)),
          JSON.stringify(canonicalAnswers),
        ]);
        assert.equal(v2Res.rows[0]?.submit_quiz_verified.status, 'VERIFIED');
        assert.equal(v2Res.rows[0]?.submit_quiz_verified.receipt.passed, true);
        assert.equal(v2Res.rows[0]?.submit_quiz_verified.receipt.xpAwarded, 0);
      });

      // Negative checks on new/legacy RPCs (anon has no EXECUTE grant -> 42501; null auth.uid() -> 28000)
      await expectError(
        'anon submit_quiz rejected',
        () =>
          withRole(db, 'anon', null, (tx) =>
            tx.query(`SELECT public.submit_quiz('quiz-ai-basics', '{}'::jsonb);`),
          ),
        ['42501', '28000'],
      );
      await expectError(
        'anon record_study_minutes rejected',
        () =>
          withRole(db, 'anon', null, (tx) =>
            tx.query(`SELECT public.record_study_minutes(10);`),
          ),
        ['42501', '28000'],
      );
      await expectError(
        'authenticated null sub submit_quiz rejected',
        () =>
          withRole(db, 'authenticated', null, (tx) =>
            tx.query(`SELECT public.submit_quiz('quiz-ai-basics', '{}'::jsonb);`),
          ),
        ['28000'],
      );
      await expectError(
        'student-b unenrolled submit_quiz rejected',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(`SELECT public.submit_quiz('quiz-ai-basics', '{}'::jsonb);`),
          ),
        ['42501'],
      );
    } finally {
      await db.close();
    }
  });

  /* 2. Additive Migration Upgrade Test (Legacy AXON Web DB -> Beun Academy v2) */
  test('D4-02. Additive upgrade from legacy AXON Web baseline preserves user IDs, attempts & XP', async () => {
    const db = new PGlite();
    try {
      await db.exec(SUPABASE_STUB_SQL);
      await db.exec(LEGACY_AXON_WEB_BASELINE_SQL);

      // Seed legacy Web users, catalog, enrollment, attempt & XP BEFORE Beun Academy v2 migrations
      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data)
         VALUES ($1, 'legacy-user@beun.test', '{"display_name":"Eski Kullanıcı"}'::jsonb);`,
        [IDS.studentA],
      );
      await db.query(
        `INSERT INTO public.profiles (id, display_name, role) VALUES ($1, 'Eski Kullanıcı', 'user');`,
        [IDS.studentA],
      );
      await db.query(`INSERT INTO public.user_preferences (profile_id) VALUES ($1);`, [IDS.studentA]);
      await db.query(
        `INSERT INTO public.user_levels (profile_id, level, total_xp, title) VALUES ($1, 1, 100, 'Başlangıç');`,
        [IDS.studentA],
      );
      await db.exec(`
        INSERT INTO public.categories (id, slug, name, position) VALUES ('cat-legacy', 'legacy', 'Legacy', 1);
        INSERT INTO public.courses (id, slug, category_id, title, published) VALUES ('course-legacy', 'legacy-course', 'cat-legacy', 'Legacy Course', true);
        INSERT INTO public.course_modules (id, course_id, name, position) VALUES ('mod-legacy', 'course-legacy', 'Module 1', 1);
        INSERT INTO public.lessons (id, module_id, title, type, completion_rule, position, xp_reward)
          VALUES ('lesson-legacy', 'mod-legacy', 'Lesson 1', 'quiz', 'quiz_pass', 1, 20);
        INSERT INTO public.quizzes (id, lesson_id, course_id, title, pass_percent, xp_reward)
          VALUES ('quiz-legacy', 'lesson-legacy', 'course-legacy', 'Legacy Quiz', 70, 25);
        INSERT INTO public.questions (id, quiz_id, type, prompt, points, position)
          VALUES ('q-leg-1', 'quiz-legacy', 'truefalse', 'Doğru mu?', 10, 1);
        INSERT INTO public.answer_options (id, question_id, label, is_correct, position)
          VALUES ('ao-leg-1', 'q-leg-1', 'Doğru', true, 1), ('ao-leg-2', 'q-leg-1', 'Yanlış', false, 2);
      `);

      await db.query(
        `INSERT INTO public.enrollments (profile_id, course_id) VALUES ($1, 'course-legacy');`,
        [IDS.studentA],
      );
      await db.query(
        `INSERT INTO public.quiz_attempts (id, profile_id, quiz_id, lesson_id, status, score, max_score, percent, passed, completed_at)
         VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', $1, 'quiz-legacy', 'lesson-legacy', 'completed', 10, 10, 100, true, now());`,
        [IDS.studentA],
      );
      await db.query(
        `INSERT INTO public.xp_transactions (profile_id, event_key, amount, reason, course_id)
         VALUES ($1, 'legacy:bonus', 100, 'Legacy XP', 'course-legacy');`,
        [IDS.studentA],
      );
      await db.query(
        `INSERT INTO public.learning_notes (profile_id, lesson_id, body) VALUES ($1, 'lesson-legacy', 'Eski not');`,
        [IDS.studentA],
      );
      await db.query(
        `INSERT INTO public.saved_items (profile_id, item_type, item_id) VALUES ($1, 'course', 'course-legacy');`,
        [IDS.studentA],
      );

      // Extract Part 1 additive legacy column expansion from 0007 so 0001..0006 indexes/RPCs
      // apply cleanly on top of pre-existing AXON Academy Web tables without touching rows.
      const files = getMigrationFiles();
      const patchFile = files.find((f) => f.startsWith('0007_'));
      assert.ok(patchFile, 'Missing 0007 additive patch migration');
      const patchSql = fs.readFileSync(path.join(MIGRATIONS_DIR, patchFile), 'utf8');
      const part1Match = patchSql.match(
        /-- PART 1: ADDITIVE_LEGACY_EXPANSION_START([\s\S]*?)-- PART 1: ADDITIVE_LEGACY_EXPANSION_END/,
      );
      assert.ok(part1Match?.[1], 'Missing PART 1 additive legacy expansion block in 0007');
      await db.exec(`BEGIN;\n${part1Match[1]}\nCOMMIT;`);

      await applyAllMigrations(db);

      // Verify zero data loss on upgraded DB
      const profileCheck = await db.query<{ id: string; revision: number }>(
        `SELECT id, revision FROM public.profiles WHERE id = $1;`,
        [IDS.studentA],
      );
      assert.equal(profileCheck.rows[0]?.id, IDS.studentA);
      assert.equal(profileCheck.rows[0]?.revision, 1);

      const attemptCheck = await db.query<{ id: string; quiz_version: number; passed: boolean }>(
        `SELECT id, quiz_version, passed FROM public.quiz_attempts WHERE profile_id = $1;`,
        [IDS.studentA],
      );
      assert.equal(attemptCheck.rows.length, 1);
      assert.equal(attemptCheck.rows[0]?.quiz_version, 1);
      assert.equal(attemptCheck.rows[0]?.passed, true);

      const xpCheck = await db.query<{ sum: string }>(
        `SELECT sum(amount) AS sum FROM public.xp_transactions WHERE profile_id = $1;`,
        [IDS.studentA],
      );
      assert.equal(Number(xpCheck.rows[0]?.sum), 100);

      const noteCheck = await db.query<{ body: string; revision: number; deleted_at: string | null }>(
        `SELECT body, revision, deleted_at FROM public.learning_notes WHERE profile_id = $1;`,
        [IDS.studentA],
      );
      assert.equal(noteCheck.rows[0]?.body, 'Eski not');
      assert.equal(noteCheck.rows[0]?.revision, 1);
      assert.equal(noteCheck.rows[0]?.deleted_at, null);

      // Verify new v2 RPCs work seamlessly on the upgraded legacy data
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const bm = await tx.query<{ revision: number; bookmarked: boolean }>(
          `SELECT revision, bookmarked FROM public.set_bookmark_v2('course', 'course-legacy', false, 1, 'op-upgrade-bm-1');`,
        );
        assert.equal(bm.rows[0]?.revision, 2);
        assert.equal(bm.rows[0]?.bookmarked, false);

        const qv2 = await tx.query<{
          submit_quiz_verified: { status: string; receipt: { passed: boolean; xpAwarded: number } };
        }>(
          `SELECT public.submit_quiz_verified('quiz-legacy', 1, 'att-upgrade-1', $1, $2::jsonb);`,
          [
            sha256Text('upgrade-q'),
            JSON.stringify({ 'q-leg-1': { type: 'boolean', selectedOptionId: 'ao-leg-1' } }),
          ],
        );
        assert.equal(qv2.rows[0]?.submit_quiz_verified.status, 'VERIFIED');
        assert.equal(qv2.rows[0]?.submit_quiz_verified.receipt.passed, true);
        assert.equal(qv2.rows[0]?.submit_quiz_verified.receipt.xpAwarded, 25);
      });
    } finally {
      await db.close();
    }
  });

  /* 3. Backup & Restore Verification (Isolated PGlite Snapshot -> Fresh PGlite Restore -> Checksum Parity) */
  test('D4-03. Isolated Backup & Restore verifies 100% row counts, FK integrity, and SHA-256 checksums', async () => {
    const sourceDb = new PGlite();
    const targetDb = new PGlite();
    try {
      await sourceDb.exec(SUPABASE_STUB_SQL);
      await applyAllMigrations(sourceDb);
      await sourceDb.exec(fs.readFileSync(SEED_FILE, 'utf8'));

      await sourceDb.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data)
         VALUES
           ($1, 'student-a@beun.test', '{"display_name":"Öğrenci A"}'::jsonb),
           ($2, 'student-b@beun.test', '{"display_name":"Öğrenci B"}'::jsonb),
           ($3, 'admin@beun.test', '{"display_name":"Yönetici"}'::jsonb)
         ON CONFLICT (id) DO NOTHING;`,
        [IDS.studentA, IDS.studentB, IDS.admin],
      );
      await sourceDb.query(`UPDATE public.profiles SET role = 'admin' WHERE id = $1;`, [IDS.admin]);
      await sourceDb.exec(`
        INSERT INTO storage.objects (bucket_id, name, owner, metadata)
        VALUES
          ('course-covers', 'course-ai-101/cover.webp', '${IDS.admin}', '{"mimetype":"image/webp","size":10240}'::jsonb),
          ('user-avatars', '${IDS.studentA}/avatar.png', '${IDS.studentA}', '{"mimetype":"image/png","size":4096}'::jsonb)
        ON CONFLICT (bucket_id, name) DO NOTHING;
      `);

      // Populate realistic transactional & personal rows in sourceDb
      await withRole(sourceDb, 'authenticated', IDS.studentA, async (tx) => {
        await tx.query(`SELECT public.enroll_in_course_v2('course-ai-101', 'op-bk-enroll-1');`);
        await tx.query(`SELECT public.complete_lesson_v2('lesson-ai-intro', 'op-bk-comp-1');`);
        const answers = {
          'q-single': { type: 'single', selectedOptionId: 'ao-single-1' },
          'q-multiple': { type: 'multiple', selectedOptionIds: ['ao-mult-1', 'ao-mult-2'] },
          'q-boolean': { type: 'boolean', selectedOptionId: 'ao-bool-1' },
          'q-fill': { type: 'fill', text: 'istanbul' },
          'q-ordering': { type: 'ordering', orderedOptionIds: ['ao-ord-1', 'ao-ord-2', 'ao-ord-3'] },
          'q-matching': {
            type: 'matching',
            pairs: {
              'ao-match-1': 'Sayısal dizi temsili',
              'ao-match-2': 'Metin alt birimi',
              'ao-match-3': 'Bağlam penceresi',
            },
          },
          'q-image': { type: 'image', selection: { kind: 'region', regionId: 'reg-hidden' } },
        };
        await tx.query(
          `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, 'att-bk-1', $1, $2::jsonb);`,
          [sha256Text(JSON.stringify(answers)), JSON.stringify(answers)],
        );
        await tx.query(`SELECT public.set_bookmark_v2('course', 'course-ai-101', true, 0, 'op-bk-bm-1');`);
        await tx.query(
          `INSERT INTO public.learning_notes (profile_id, lesson_id, body, operation_id)
           VALUES ($1, 'lesson-ai-intro', 'Backup test notu', 'op-bk-note-1');`,
          [IDS.studentA],
        );
        await tx.query(
          `INSERT INTO public.learning_events (profile_id, title, starts_at, duration_minutes, tz, operation_id)
           VALUES ($1, 'Tekrar Oturumu', '2026-11-28T09:00:00Z', 30, 'Europe/Istanbul', 'op-bk-evt-1');`,
          [IDS.studentA],
        );
        await tx.query(
          `INSERT INTO public.user_devices (profile_id, push_token, platform)
           VALUES ($1, 'expo-token-bk', 'android');`,
          [IDS.studentA],
        );
        await tx.query(
          `INSERT INTO public.search_history (profile_id, query, result_count)
           VALUES ($1, 'yapay zeka', 1);`,
          [IDS.studentA],
        );
        await tx.query(
          `INSERT INTO public.content_downloads (profile_id, course_id, lesson_id, asset_id, content_version, status)
           VALUES ($1, 'course-ai-101', 'lesson-ai-intro', '77777777-7777-4777-8777-777777777701', 1, 'downloaded');`,
          [IDS.studentA],
        );
      });

      await sourceDb.exec(`INSERT INTO public.lesson_video_versions
        (lesson_id, version, registration_id, registration_hash, storage_object_id,
         object_path, storage_updated_at, sha256, byte_size, duration_ms)
        VALUES ('lesson-ai-intro', 1, 'a1000000-0000-4000-8000-000000000002', repeat('a', 64),
          'a2000000-0000-4000-8000-000000000002', 'fixture/backup.mp4', now(), repeat('b', 64), 1, 1)`);
      const sourceSnap = await snapshotDatabase(sourceDb);
      assert.equal(sourceSnap.publicTables.length, 37);

      // Fresh target PGlite: schema only (no seed), then restore logical snapshot
      await targetDb.exec(SUPABASE_STUB_SQL);
      await applyAllMigrations(targetDb);

      // Disable triggers before restoring auth.users & public tables so backed-up timestamps/roles are preserved verbatim.
      await targetDb.exec(`
        ALTER TABLE auth.users DISABLE TRIGGER trg_auth_users_after_insert;
        ALTER TABLE public.profiles DISABLE TRIGGER trg_profiles_after_insert;
        ALTER TABLE public.profiles DISABLE TRIGGER trg_profiles_updated_at;
        ALTER TABLE public.courses DISABLE TRIGGER trg_courses_search_vector;
      `);
      await restoreTableRows(targetDb, sourceSnap.authUsers);
      for (const tbl of sourceSnap.publicTables) {
        await restoreTableRows(targetDb, tbl);
      }
      await restoreTableRows(targetDb, sourceSnap.storageObjects);
      await targetDb.exec(`
        ALTER TABLE auth.users ENABLE TRIGGER trg_auth_users_after_insert;
        ALTER TABLE public.profiles ENABLE TRIGGER trg_profiles_after_insert;
        ALTER TABLE public.profiles ENABLE TRIGGER trg_profiles_updated_at;
        ALTER TABLE public.courses ENABLE TRIGGER trg_courses_search_vector;
      `);

      const targetSnap = await snapshotDatabase(targetDb);
      assert.equal(targetSnap.authUsers.rowCount, sourceSnap.authUsers.rowCount);
      assert.equal(targetSnap.authUsers.checksum, sourceSnap.authUsers.checksum);
      assert.equal(targetSnap.storageObjects.rowCount, sourceSnap.storageObjects.rowCount);
      assert.equal(targetSnap.storageObjects.checksum, sourceSnap.storageObjects.checksum);

      for (let i = 0; i < sourceSnap.publicTables.length; i++) {
        const src = sourceSnap.publicTables[i]!;
        const dst = targetSnap.publicTables[i]!;
        assert.equal(dst.table, src.table);
        assert.equal(dst.rowCount, src.rowCount, `Row count mismatch on ${src.table}`);
        assert.equal(dst.checksum, src.checksum, `SHA-256 checksum mismatch on ${src.table}`);
      }
      assert.equal(targetSnap.manifestChecksum, sourceSnap.manifestChecksum);

      // Verify FK integrity & post-restore RPC queryability
      const orphanReceipts = await targetDb.query<{ count: string }>(
        `SELECT count(*) FROM public.quiz_receipts qr
         LEFT JOIN public.quiz_attempts qa ON qa.id = qr.attempt_id
         WHERE qa.id IS NULL;`,
      );
      assert.equal(Number(orphanReceipts.rows[0]?.count), 0);

      await withRole(targetDb, 'authenticated', IDS.studentA, async (tx) => {
        const receipt = await tx.query<{ read_verified_receipt: { passed: boolean } | null }>(
          `SELECT public.read_verified_receipt('att-bk-1');`,
        );
        assert.equal(receipt.rows[0]?.read_verified_receipt?.passed, true);
      });

      console.log(
        `[BACKUP/RESTORE OK] tables=37+2, manifestSHA256=${sourceSnap.manifestChecksum}, totalPublicRows=${sourceSnap.publicTables.reduce((a, b) => a + b.rowCount, 0)}`,
      );
    } finally {
      await sourceDb.close();
      await targetDb.close();
    }
  });

  /* 4. Full 37-Table RLS, Grants, Views, Storage & SECURITY DEFINER Search Path Matrix */
  test('D4-04. Full 37/37 RLS, least-privilege grants, views, storage & SECURITY DEFINER search_path audit', async () => {
    const db = new PGlite();
    try {
      await db.exec(SUPABASE_STUB_SQL);
      await applyAllMigrations(db);
      await db.exec(fs.readFileSync(SEED_FILE, 'utf8'));

      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data)
         VALUES
           ($1, 'student-a@beun.test', '{"display_name":"Öğrenci A"}'::jsonb),
           ($2, 'student-b@beun.test', '{"display_name":"Öğrenci B"}'::jsonb),
           ($3, 'admin@beun.test', '{"display_name":"Yönetici"}'::jsonb)
         ON CONFLICT (id) DO NOTHING;`,
        [IDS.studentA, IDS.studentB, IDS.admin],
      );
      await db.query(`UPDATE public.profiles SET role = 'admin' WHERE id = $1;`, [IDS.admin]);

      // 1) 37/37 public tables have RLS enabled
      const rlsRows = await db.query<{ tablename: string; rowsecurity: boolean }>(
        `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;`,
      );
      assert.equal(rlsRows.rows.length, 37, `Expected exactly 37 public tables, got ${rlsRows.rows.length}`);
      for (const tbl of EXPECTED_37_TABLES) {
        const match = rlsRows.rows.find((r) => r.tablename === tbl);
        assert.ok(match, `Missing public.${tbl}`);
        assert.equal(match.rowsecurity, true, `RLS disabled on public.${tbl}`);
      }

      // 2) Grant matrix audit: anon has 0 access on private tables; authenticated has 0 write grants on server-authoritative tables
      const anonPrivateTables = [
        'profiles',
        'user_preferences',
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
        'mission_progress',
        'user_achievements',
        'streak_days',
        'learning_activity',
        'notifications',
        'search_history',
        'user_devices',
        'content_downloads',
        'operation_idempotency',
      ];
      for (const tbl of anonPrivateTables) {
        const priv = await db.query<{ sel: boolean; ins: boolean; upd: boolean; del: boolean }>(
          `SELECT
             has_table_privilege('anon', $1, 'SELECT') AS sel,
             has_table_privilege('anon', $1, 'INSERT') AS ins,
             has_table_privilege('anon', $1, 'UPDATE') AS upd,
             has_table_privilege('anon', $1, 'DELETE') AS del;`,
          [`public.${tbl}`],
        );
        const p = priv.rows[0]!;
        assert.equal(p.sel || p.ins || p.upd || p.del, false, `anon has unexpected privilege on ${tbl}`);
      }

      const serverAuthTables = [
        'quiz_attempts',
        'quiz_answers',
        'quiz_receipts',
        'lesson_progress',
        'course_progress',
        'xp_transactions',
        'user_levels',
        'mission_progress',
        'user_achievements',
        'streak_days',
        'learning_activity',
        'operation_idempotency',
      ];
      for (const tbl of serverAuthTables) {
        const priv = await db.query<{ sel: boolean; ins: boolean; upd: boolean; del: boolean }>(
          `SELECT
             has_table_privilege('authenticated', $1, 'SELECT') AS sel,
             has_table_privilege('authenticated', $1, 'INSERT') AS ins,
             has_table_privilege('authenticated', $1, 'UPDATE') AS upd,
             has_table_privilege('authenticated', $1, 'DELETE') AS del;`,
          [`public.${tbl}`],
        );
        const p = priv.rows[0]!;
        assert.equal(p.sel, true, `authenticated missing SELECT on ${tbl}`);
        assert.equal(p.ins || p.upd || p.del, false, `authenticated has write grant on server-auth ${tbl}`);
      }

      // 3) Every SECURITY DEFINER function in public schema has fixed search_path without pg_temp
      const secDefRes = await db.query<{ proname: string; proconfig: string[] | null }>(
        `SELECT p.proname, p.proconfig
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.prosecdef = true
         ORDER BY p.proname;`,
      );
      assert.ok(secDefRes.rows.length >= 16, 'Expected at least 16 SECURITY DEFINER functions');
      for (const fn of secDefRes.rows) {
        const sp = fn.proconfig?.find((cfg) => cfg.startsWith('search_path='));
        assert.ok(sp, `SECURITY DEFINER function ${fn.proname} is missing fixed search_path`);
        assert.ok(
          sp === 'search_path=public' || sp === 'search_path=public, auth' ||
            (fn.proname === 'register_verified_lesson_video_version' &&
              sp === 'search_path=pg_catalog, public, auth, storage'),
          `SECURITY DEFINER function ${fn.proname} has unsafe ${sp}`,
        );
        assert.equal(sp.includes('pg_temp'), false, `${fn.proname} search_path must not include pg_temp`);
      }

      // 4) Internal helper functions must NOT be executable by PUBLIC, anon, or authenticated
      const internalHelpers = [
        'award_xp(uuid,text,integer,text,text)',
        'record_activity(uuid,date,integer,integer,integer,text,text,text)',
        'recalc_course_progress(uuid,text,text)',
        'sync_missions(uuid)',
        'sync_achievements(uuid)',
        'internal_complete_lesson(uuid,text,boolean)',
      ];
      for (const sig of internalHelpers) {
        const execCheck = await db.query<{ anon_ok: boolean; auth_ok: boolean }>(
          `SELECT
             has_function_privilege('anon', $1, 'EXECUTE') AS anon_ok,
             has_function_privilege('authenticated', $1, 'EXECUTE') AS auth_ok;`,
          [`public.${sig}`],
        );
        assert.equal(execCheck.rows[0]?.anon_ok, false, `anon can execute ${sig}`);
        assert.equal(execCheck.rows[0]?.auth_ok, false, `authenticated can execute ${sig}`);
      }

      // 5) Direct writes to answer_options & xp_transactions rejected for anon, student-a, student-b
      for (const roleSpec of [
        { role: 'anon' as const, uid: null },
        { role: 'authenticated' as const, uid: IDS.studentA },
        { role: 'authenticated' as const, uid: IDS.studentB },
      ]) {
        await expectError(
          `${roleSpec.role} direct INSERT xp_transactions`,
          () =>
            withRole(db, roleSpec.role, roleSpec.uid, (tx) =>
              tx.query(
                `INSERT INTO public.xp_transactions (profile_id, event_key, amount)
                 VALUES ($1, 'hack-xp', 500);`,
                [IDS.studentA],
              ),
            ),
          ['42501'],
        );
        await expectError(
          `${roleSpec.role} direct INSERT answer_options`,
          () =>
            withRole(db, roleSpec.role, roleSpec.uid, (tx) =>
              tx.query(
                `INSERT INTO public.answer_options (id, question_id, label, is_correct, position)
                 VALUES ('ao-illegal', 'q-single', 'Hile', true, 99);`,
              ),
            ),
          ['42501'],
        );
      }

      // 6) Unpublished course content_downloads blocked even if enrolled before unpublish
      await db.query(
        `INSERT INTO public.enrollments (profile_id, course_id) VALUES ($1, 'course-draft-301') ON CONFLICT DO NOTHING;`,
        [IDS.studentA],
      );
      await expectError(
        'student-a content_downloads on unpublished course blocked',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `INSERT INTO public.content_downloads (profile_id, course_id, lesson_id, asset_id, content_version, status)
               VALUES ($1, 'course-draft-301', 'lesson-draft-1', '77777777-7777-4777-8777-777777777701', 1, 'downloaded');`,
              [IDS.studentA],
            ),
          ),
        ['42501'],
      );

      const fakeSeedInstructors = await db.query<{ count: string }>(
        `SELECT count(*) FROM public.courses
         WHERE (instructor_name IS NOT NULL AND instructor_name <> 'Beün Academy İçerik Ekibi')
            OR instructor_title IS NOT NULL;`,
      );
      assert.equal(
        Number(fakeSeedInstructors.rows[0]?.count),
        0,
        'dev_seed.sql must contain 0 fabricated academic instructor names/titles',
      );

      const startV2Priv = await db.query<{ anon_ok: boolean; auth_ok: boolean }>(
        `SELECT
           has_function_privilege('anon', 'public.mark_lesson_started_v2(text,text)', 'EXECUTE') AS anon_ok,
           has_function_privilege('authenticated', 'public.mark_lesson_started_v2(text,text)', 'EXECUTE') AS auth_ok;`,
      );
      assert.equal(startV2Priv.rows[0]?.anon_ok, false);
      assert.equal(startV2Priv.rows[0]?.auth_ok, true);

      console.log(
        `[SECURITY AUDIT OK] rlsTables=37/37, securityDefinerFns=${secDefRes.rows.length}, internalHelpersRevoked=${internalHelpers.length}`,
      );
    } finally {
      await db.close();
    }
  });

  /* 5. Secret / PII Leak Scan across src/, modules/, supabase/, docs/, app.config.ts, .env.example */
  test('D4-05. Secret & PII scan finds 0 hardcoded JWTs, service_role keys, or private keys', async () => {
    const scanTargets = [
      ...collectFiles(path.join(ROOT_DIR, 'src'), ['.ts', '.tsx', '.js', '.json']),
      ...collectFiles(path.join(ROOT_DIR, 'modules'), ['.ts', '.tsx', '.kt', '.swift', '.gradle']),
      ...collectFiles(path.join(ROOT_DIR, 'supabase'), ['.sql', '.ts']),
      ...collectFiles(path.join(ROOT_DIR, 'docs'), ['.md']),
      path.join(ROOT_DIR, 'app.config.ts'),
      path.join(ROOT_DIR, '.env.example'),
    ].filter((file) => fs.existsSync(file));

    const jwtPattern = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
    const secretAssignPattern =
      /(?:SUPABASE_SERVICE_ROLE_KEY|SERVICE_ROLE_KEY|API_SECRET|PRIVATE_KEY)\s*[:=]\s*['"`][A-Za-z0-9+/=._-]{20,}['"`]/g;
    const providerKeyPattern = /(?:sb_secret_[A-Za-z0-9_-]{16,}|sk_live_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35})/g;
    const privateKeyPemPattern = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g;
    const publicServiceRolePattern = /EXPO_PUBLIC_[A-Z0-9_]*SERVICE_ROLE/g;

    const findings: string[] = [];

    for (const filePath of scanTargets) {
      const content = fs.readFileSync(filePath, 'utf8');
      const rel = path.relative(ROOT_DIR, filePath);

      for (const [label, regex] of [
        ['hardcoded_jwt', jwtPattern],
        ['secret_assignment', secretAssignPattern],
        ['provider_api_key', providerKeyPattern],
        ['pem_private_key', privateKeyPemPattern],
        ['expo_public_service_role', publicServiceRolePattern],
      ] as const) {
        const matches = content.match(regex);
        if (matches && matches.length > 0) {
          findings.push(`${rel}: ${label} (${matches.length})`);
        }
      }
    }

    assert.deepEqual(findings, [], `Secret/PII scan found violations: ${findings.join('; ')}`);
    console.log(`[SECRET SCAN OK] scannedFiles=${scanTargets.length}, violations=0`);
  });

  /* 6. Five Starter Courses (catalog_5_courses.sql) 2x Idempotent Import, AXON Web Preservation & RLS Verification */
  test('D4-06. catalog_5_courses.sql 2x idempotent import on 0001..0008 preserves AXON Web, enforces 5/15/30/15/60 counts, 0 fake instructors, and RLS', async () => {
    assert.ok(fs.existsSync(CATALOG_5_SEED_FILE), `Missing 5-course seed: ${CATALOG_5_SEED_FILE}`);
    const catalogSql = fs.readFileSync(CATALOG_5_SEED_FILE, 'utf8');

    const db = new PGlite();
    try {
      await db.exec(SUPABASE_STUB_SQL);
      await applyAllMigrations(db);

      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data)
         VALUES
           ($1, 'student-a@beun.test', '{"display_name":"Öğrenci A"}'::jsonb),
           ($2, 'student-b@beun.test', '{"display_name":"Öğrenci B"}'::jsonb),
           ($3, 'admin@beun.test', '{"display_name":"Yönetici"}'::jsonb)
         ON CONFLICT (id) DO NOTHING;`,
        [IDS.studentA, IDS.studentB, IDS.admin],
      );
      await db.query(`UPDATE public.profiles SET role = 'admin' WHERE id = $1;`, [IDS.admin]);

      // Pre-seed existing AXON Academy Web courses to prove non-destructive additive coexistence
      await db.exec(`
        INSERT INTO public.categories (id, slug, name, position)
        VALUES
          ('cat-ai', 'yapay-zeka', 'Existing category name', 1),
          ('cat-data', 'veri-bilimi', 'Veri Bilimi', 2)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.courses (id, slug, category_id, title, published, instructor_name)
        VALUES
          ('course-axon-ai-101', 'yapay-zekaya-giris', 'cat-ai', 'AXON Web Yapay Zekaya Giriş', true, 'AXON Web Ekibi'),
          ('course-axon-data-101', 'sql-ile-veri-sorgulama', 'cat-data', 'AXON Web SQL ile Veri Sorgulama', true, 'AXON Web Ekibi')
        ON CONFLICT (id) DO NOTHING;
      `);

      await db.query(`UPDATE public.categories SET description = 'Existing description', accent = '#123456', artwork_key = 'existing-art', position = 19 WHERE id = 'cat-ai'`);
      // Run catalog_5_courses.sql twice consecutively to verify idempotency
      await db.exec(catalogSql);
      await db.exec(catalogSql);
      await db.query(`INSERT INTO public.enrollments (profile_id, course_id) VALUES ($1, 'course-beun-python-101')`, [IDS.studentA]);
      await expectError('anon text manifest', () => withRole(db, 'anon', null, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'course', 'course-beun-python-101')`)), ['42501']);
      await expectError('authenticated without uid', () => withRole(db, 'authenticated', null, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'course', 'course-beun-python-101')`)), ['28000']);
      await expectError('unenrolled text manifest', () => withRole(db, 'authenticated', IDS.studentB, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'course', 'course-beun-python-101')`)), ['42501']);
      await expectError('invalid text scope', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'invalid', 'x')`)), ['22023']);
      // The manifest is a text-only projection: a course containing video/image media fails closed.
      await expectError('course scope with media is not a text-only package', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'course', 'course-beun-python-101')`)), ['0A000']);
      // Remove media-bearing blocks so the text-only projection can be verified for all five courses.
      await db.exec(`DELETE FROM public.lesson_blocks WHERE type IN ('youtube', 'image');`);
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const result = await tx.query<{ result: { snapshot: string; sha256: string } }>(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'course', 'course-beun-python-101') AS result`);
        const manifest = result.rows[0]!.result;
        const data = JSON.parse(manifest.snapshot);
        assert.equal(data.scope.kind, 'course');
        assert.equal(data.course.id, 'course-beun-python-101');
        assert.equal(data.modules.length, 3);
        assert.equal(data.modules.reduce((n: number, m: { lessons: unknown[] }) => n + m.lessons.length, 0), 6);
        assert.ok(!/"(?:is_correct|match_key|explanation|uri)"/.test(manifest.snapshot));
        const digest = await tx.query<{ hash: string }>(`SELECT encode(sha256(convert_to($1, 'UTF8')), 'hex') AS hash`, [manifest.snapshot]);
        assert.equal(manifest.sha256, digest.rows[0]!.hash);
        assert.equal(data.accountId, IDS.studentA);
        assert.deepEqual(data.modules.map((m: { position: number }) => m.position), [1, 2, 3]);
        for (const [kind, id, expected] of [['module', 'mod-beun-python-1', 2], ['lesson', 'lesson-beun-python-m1-l1', 1]] as const) {
          const scoped = await tx.query<{ result: { snapshot: string } }>(`SELECT public.get_course_text_download_manifest('course-beun-python-101', $1, $2) AS result`, [kind, id]);
          const parsed = JSON.parse(scoped.rows[0]!.result.snapshot);
          assert.equal(parsed.scope.kind, kind);
          assert.equal(parsed.scope.id, id);
          assert.equal(parsed.modules.length, 1);
          assert.equal(parsed.modules[0].lessons.length, expected);
        }
      });
      await expectError('scope course mismatch', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'lesson', 'lesson-beun-web-m1-l1')`)), ['P0002']);
      await db.query(`UPDATE public.courses SET published = false WHERE id = 'course-beun-python-101'`);
      await expectError('unpublished text manifest', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'course', 'course-beun-python-101')`)), ['42501']);
      await db.query(`UPDATE public.courses SET published = true WHERE id = 'course-beun-python-101'`);
      for (const key of ['web', 'sql', 'sec', 'ai']) {
        const courseId = `course-beun-${key}-101`;
        await db.query(`INSERT INTO public.enrollments (profile_id, course_id) VALUES ($1, $2)`, [IDS.studentA, courseId]);
        await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
          const row = await tx.query<{ result: { snapshot: string } }>(`SELECT public.get_course_text_download_manifest($1, 'course', $1) AS result`, [courseId]);
          const value = JSON.parse(row.rows[0]!.result.snapshot);
          assert.equal(value.modules.length, 3);
          assert.equal(value.modules.reduce((n: number, m: { lessons: unknown[] }) => n + m.lessons.length, 0), 6);
        });
      }
      await db.query(`INSERT INTO public.lesson_assets (lesson_id, kind, uri) VALUES ('lesson-beun-python-m1-l2', 'image', 'unverified')`);
      await expectError('selected lesson asset unsupported', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'lesson', 'lesson-beun-python-m1-l2')`)), ['0A000']);
      await withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'lesson', 'lesson-beun-python-m1-l1')`));
      await db.query(`DELETE FROM public.lesson_assets WHERE lesson_id = 'lesson-beun-python-m1-l2' AND uri = 'unverified'`);
      await db.query(`INSERT INTO public.course_modules (id, course_id, name, position) VALUES ('empty-test-module', 'course-beun-python-101', 'Empty test', 99)`);
      await expectError('empty selected module', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'course', 'course-beun-python-101')`)), ['0A000']);
      await expectError('empty module scope', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'module', 'empty-test-module')`)), ['0A000']);
      await withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.get_course_text_download_manifest('course-beun-python-101', 'lesson', 'lesson-beun-python-m1-l1')`));
      await db.query(`DELETE FROM public.course_modules WHERE id = 'empty-test-module'`);
      const existingCategory = await db.query(`SELECT slug, name, description, accent, artwork_key, position FROM public.categories WHERE id = 'cat-ai'`);
      assert.deepEqual(existingCategory.rows[0], { slug: 'yapay-zeka', name: 'Existing category name', description: 'Existing description', accent: '#123456', artwork_key: 'existing-art', position: 19 }, 'existing category must be preserved');

      // 1) Exact Beun 5-course topology counts (0 duplicates on 2nd import)
      const courseCount = await db.query<{ count: string }>(
        `SELECT count(*) FROM public.courses WHERE id LIKE 'course-beun-%';`,
      );
      const moduleCount = await db.query<{ count: string }>(
        `SELECT count(*) FROM public.course_modules WHERE id LIKE 'mod-beun-%';`,
      );
      const lessonCount = await db.query<{ count: string }>(
        `SELECT count(*) FROM public.lessons WHERE id LIKE 'lesson-beun-%';`,
      );
      const quizCount = await db.query<{ count: string }>(
        `SELECT count(*) FROM public.quizzes WHERE id LIKE 'quiz-beun-%';`,
      );
      const questionCount = await db.query<{ count: string }>(
        `SELECT count(*) FROM public.questions WHERE id LIKE 'q-beun-%';`,
      );
      assert.equal(Number(courseCount.rows[0]?.count), 5);
      assert.equal(Number(moduleCount.rows[0]?.count), 15);
      assert.equal(Number(lessonCount.rows[0]?.count), 30);
      assert.equal(Number(quizCount.rows[0]?.count), 15);
      assert.equal(Number(questionCount.rows[0]?.count), 60);

      // Verify exact 5 expected slugs
      const slugs = await db.query<{ slug: string }>(
        `SELECT slug FROM public.courses WHERE id LIKE 'course-beun-%' ORDER BY slug;`,
      );
      assert.deepEqual(
        slugs.rows.map((r) => r.slug),
        ['python-temelleri', 'siber-guvenlik', 'sql-veritabani', 'web-gelistirme', 'yapay-zeka-temelleri'],
      );

      // Verify all 7 canonical question types are present across the 60 questions
      const qTypes = await db.query<{ type: string }>(
        `SELECT DISTINCT type FROM public.questions WHERE id LIKE 'q-beun-%' ORDER BY type;`,
      );
      assert.deepEqual(
        qTypes.rows.map((r) => r.type),
        ['boolean', 'fill', 'image', 'matching', 'multiple', 'ordering', 'single'],
      );

      // 2) Existing AXON Web rows preserved intact (total 7 courses = 5 Beun + 2 AXON Web)
      const axonCourses = await db.query<{ id: string; slug: string; title: string }>(
        `SELECT id, slug, title FROM public.courses WHERE id LIKE 'course-axon-%' ORDER BY id;`,
      );
      assert.deepEqual(axonCourses.rows, [
        { id: 'course-axon-ai-101', slug: 'yapay-zekaya-giris', title: 'AXON Web Yapay Zekaya Giriş' },
        { id: 'course-axon-data-101', slug: 'sql-ile-veri-sorgulama', title: 'AXON Web SQL ile Veri Sorgulama' },
      ]);

      // 3) Zero fabricated academic names & zero fake user XP/progress
      const fakeBeunInstructors = await db.query<{ count: string }>(
        `SELECT count(*) FROM public.courses
         WHERE id LIKE 'course-beun-%'
           AND (
             (instructor_name IS NOT NULL AND instructor_name <> 'Beün Academy İçerik Ekibi')
             OR instructor_title IS NOT NULL
             OR coalesce(instructor_name, '') ~* '(Dr\\.|Prof\\.|Doç\\.|Yrd\\.|Zeynep Kaya|Ahmet Yılmaz)'
           );`,
      );
      assert.equal(Number(fakeBeunInstructors.rows[0]?.count), 0);

      const xpRows = await db.query<{ count: string }>(`SELECT count(*) FROM public.xp_transactions;`);
      assert.equal(Number(xpRows.rows[0]?.count), 0);

      // 4) RLS isolation: anon & student see 0 answer_options rows and 0 fill/image options in view
      await expectError(
        'anon SELECT answer_options with catalog_5_courses',
        () => withRole(db, 'anon', null, (tx) => tx.query(`SELECT * FROM public.answer_options;`)),
        ['42501'],
      );
      await withRole(db, 'anon', null, async (tx) => {
        const publicQuestions = await tx.query(`SELECT id, quiz_id, type, prompt, payload_json, points, position FROM public.questions WHERE id = 'q-beun-python-m1-1'`);
        assert.equal(publicQuestions.rows.length, 1, 'anon must read public question fields');
        const hiddenView = await tx.query<{ count: string }>(
          `SELECT count(*) FROM public.answer_options_view aov
           JOIN public.questions q ON q.id = aov.question_id
           WHERE q.type IN ('fill', 'image');`,
        );
        assert.equal(Number(hiddenView.rows[0]?.count), 0);
      });

      for (const [role, userId] of [['anon', null], ['authenticated', IDS.studentA]] as const) {
        await expectError(`${role} cannot read explanations`, () => withRole(db, role, userId,
          (tx) => tx.query(`SELECT explanation FROM public.questions WHERE id = 'q-beun-python-m1-1'`)), ['42501']);
        await expectError(`${role} cannot select all question columns`, () => withRole(db, role, userId,
          (tx) => tx.query(`SELECT * FROM public.questions WHERE id = 'q-beun-python-m1-1'`)), ['42501']);
      }

      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const directAnswers = await tx.query(`SELECT * FROM public.answer_options;`);
        assert.equal(directAnswers.rows.length, 0, 'student-a must see 0 rows in public.answer_options');

        const visibleBeunCourses = await tx.query<{ id: string }>(
          `SELECT id FROM public.courses WHERE id LIKE 'course-beun-%' ORDER BY id;`,
        );
        assert.equal(visibleBeunCourses.rows.length, 5);
      });

      console.log('[CATALOG_5_COURSES OK] 2x idempotent (5/15/30/15/60), AXON Web preserved, 0 fake names, RLS=0 answer_options');
    } finally {
      await db.close();
    }
  });

  test('D4-07. category id and slug collisions abort the catalog transaction', async () => {
    for (const [id, slug] of [['cat-ai', 'other-slug'], ['other-id', 'yapay-zeka']]) {
      const db = new PGlite();
      try {
        await db.exec(SUPABASE_STUB_SQL);
        await applyAllMigrations(db);
        await db.query(`INSERT INTO public.categories (id, slug, name, position) VALUES ($1, $2, 'Existing', 1)`, [id, slug]);
        await expectError('category identity collision', () => db.exec(fs.readFileSync(CATALOG_5_SEED_FILE, 'utf8')), ['P0001']);
        await db.exec('ROLLBACK');
        const rows = await db.query<{ count: string }>(`SELECT count(*) FROM public.courses WHERE id LIKE 'course-beun-%'`);
        assert.equal(Number(rows.rows[0]?.count), 0);
      } finally {
        await db.close();
      }
    }
  });

  let passed = 0;
  for (const tc of tests) {
    await tc.run();
    passed++;
    console.log(`PASS: ${tc.name}`);
  }
  console.log(`D4 COMPATIBILITY & SECURITY SUITE PASSED (${passed}/${tests.length})`);
  return passed;
}

if (require.main === module) {
  runD4CompatibilitySecurityTests().catch((err) => {
    console.error('D4 TEST SUITE FAILED:', err);
    process.exit(1);
  });
}
