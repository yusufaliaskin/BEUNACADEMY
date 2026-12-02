import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PGlite, type Transaction } from '@electric-sql/pglite';

const ROOT_DIR = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(ROOT_DIR, 'supabase', 'migrations');
const SEED_FILE = path.join(ROOT_DIR, 'supabase', 'seed', 'dev_seed.sql');

const ALL_MIGRATIONS = [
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
  expectedSubstring?: string,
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
  if (expectedSubstring) {
    assert.ok(
      String(caught).includes(expectedSubstring),
      `[${label}] expected error containing "${expectedSubstring}", got "${String(caught)}"`,
    );
  }
}

function sha256(value: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

const PERFECT_SEVEN_ANSWERS = {
  'q-single': { type: 'single', selectedOptionId: 'ao-single-1' },
  'q-multiple': { type: 'multiple', selectedOptionIds: ['ao-mult-1', 'ao-mult-2'] },
  'q-boolean': { type: 'boolean', selectedOptionId: 'ao-bool-1' },
  'q-fill': { type: 'fill', text: '  İSTANBUL  ' },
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
} as const;

const FAILING_SEVEN_ANSWERS = {
  'q-single': { type: 'single', selectedOptionId: 'ao-single-2' },
  'q-multiple': { type: 'multiple', selectedOptionIds: ['ao-mult-1', 'ao-mult-3'] },
  'q-boolean': { type: 'boolean', selectedOptionId: 'ao-bool-2' },
  'q-fill': { type: 'fill', text: 'IĞDIR' },
  'q-ordering': { type: 'ordering', orderedOptionIds: ['ao-ord-3', 'ao-ord-2', 'ao-ord-1'] },
  'q-matching': {
    type: 'matching',
    pairs: {
      'ao-match-1': 'Metin alt birimi',
      'ao-match-2': 'Sayısal dizi temsili',
      'ao-match-3': 'Bağlam penceresi',
    },
  },
  'q-image': { type: 'image', selection: { kind: 'region', regionId: 'reg-input' } },
} as const;

export async function runD2TransactionTests(): Promise<number> {
  const db = new PGlite();
  const tests: { name: string; run: () => Promise<void> }[] = [];
  const test = (name: string, run: () => Promise<void>) => {
    tests.push({ name, run });
  };

  try {
    await db.exec(SUPABASE_STUB_SQL);

    for (const file of ALL_MIGRATIONS) {
      const fullPath = path.join(MIGRATIONS_DIR, file);
      assert.ok(fs.existsSync(fullPath), `Missing migration file: ${fullPath}`);
      await db.exec(fs.readFileSync(fullPath, 'utf8'));
    }

    await db.exec(fs.readFileSync(SEED_FILE, 'utf8'));

    // Add a point-mode image question to a second published quiz to verify point-mode image scoring too
    await db.exec(`
      INSERT INTO public.quizzes (id, lesson_id, course_id, title, quiz_version, question_count, pass_percent, xp_reward, position)
      VALUES ('quiz-rn-point', 'lesson-rn-intro', 'course-rn-201', 'RN Görsel Nokta Sınavı', 1, 1, 100, 35, 1)
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.questions (id, quiz_id, type, prompt, payload_json, explanation, points, position)
      VALUES (
        'q-image-point',
        'quiz-rn-point',
        'image',
        'Hedef noktayı seçin.',
        '{"imageUrl":"lesson-media/course-rn-201/lesson-rn-intro/img.png","imageAlt":"Diyagram","aspectRatio":1.5,"selectionMode":"point","regions":[]}'::jsonb,
        'Merkez nokta doğru hedeftir.',
        20,
        1
      )
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.answer_options (id, question_id, label, is_correct, match_key, position)
      VALUES ('ao-img-pt-1', 'q-image-point', 'target-point', true, '{"xNorm":0.5,"yNorm":0.5,"radiusNorm":0.1}', 1)
      ON CONFLICT (id) DO NOTHING;
    `);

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

    test('D2-01. normalize_tr_answer implements tr-nfc-v1 trimming, space collapse, and İ/I folding', async () => {
      const r1 = await db.query<{ out: string }>(
        `SELECT public.normalize_tr_answer('  İSTANBUL   IŞIK  ', false) AS out;`,
      );
      assert.equal(r1.rows[0]?.out, 'istanbul ışık');

      const r2 = await db.query<{ out: string }>(
        `SELECT public.normalize_tr_answer('  İSTANBUL   IŞIK  ', true) AS out;`,
      );
      assert.equal(r2.rows[0]?.out, 'İSTANBUL IŞIK');
    });

    test('D2-02. Internal XP/activity/sync helpers are revoked from anon & authenticated', async () => {
      for (const fnCall of [
        `SELECT public.award_xp('${IDS.studentA}', 'hack:xp', 999, 'Hack', NULL);`,
        `SELECT public.record_activity('${IDS.studentA}', current_date, 60, 1, 100);`,
        `SELECT public.recalc_course_progress('${IDS.studentA}', 'course-ai-101');`,
        `SELECT public.sync_missions('${IDS.studentA}');`,
        `SELECT public.sync_achievements('${IDS.studentA}');`,
      ]) {
        await expectError(
          `student-a direct internal helper call: ${fnCall.slice(0, 45)}`,
          () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(fnCall)),
          ['42501'],
        );
      }
    });

    test('D2-03. submit_quiz_verified rejects unauthenticated, unenrolled, wrong version, and empty quiz', async () => {
      const hash = sha256(PERFECT_SEVEN_ANSWERS);

      await expectError(
        'anon submit_quiz_verified',
        () =>
          withRole(db, 'anon', null, (tx) =>
            tx.query(
              `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, 'att-anon', $1, $2::jsonb);`,
              [hash, JSON.stringify(PERFECT_SEVEN_ANSWERS)],
            ),
          ),
        ['42501', '28000'],
      );

      await expectError(
        'unenrolled student-a submit_quiz_verified',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, 'att-unenrolled', $1, $2::jsonb);`,
              [hash, JSON.stringify(PERFECT_SEVEN_ANSWERS)],
            ),
          ),
        ['42501'],
        'not_enrolled',
      );

      // Enroll student-a in course-ai-101 via enroll_in_course_v2
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const res = await tx.query<{ course_id: string; operation_id: string }>(
          `SELECT course_id, operation_id FROM public.enroll_in_course_v2('course-ai-101', 'op-enroll-a-1');`,
        );
        assert.equal(res.rows[0]?.course_id, 'course-ai-101');
        // Idempotent replay with same operation_id
        const replay = await tx.query<{ course_id: string }>(
          `SELECT course_id FROM public.enroll_in_course_v2('course-ai-101', 'op-enroll-a-1');`,
        );
        assert.equal(replay.rows[0]?.course_id, 'course-ai-101');
      });

      await expectError(
        'quiz_version mismatch',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `SELECT public.submit_quiz_verified('quiz-ai-basics', 99, 'att-ver-bad', $1, $2::jsonb);`,
              [hash, JSON.stringify(PERFECT_SEVEN_ANSWERS)],
            ),
          ),
        ['22023', 'P0001'],
        'quiz_version_mismatch',
      );

      // Empty quiz check
      await db.exec(`
        INSERT INTO public.quizzes (id, course_id, title, quiz_version, question_count)
        VALUES ('quiz-empty-check', 'course-ai-101', 'Boş Sınav', 1, 0)
        ON CONFLICT (id) DO NOTHING;
      `);
      await expectError(
        'quiz_empty check',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `SELECT public.submit_quiz_verified('quiz-empty-check', 1, 'att-empty', $1, '{}'::jsonb);`,
              [sha256({})],
            ),
          ),
        ['P0001'],
        'quiz_empty',
      );
    });

    test('D2-04. complete_lesson_v2 enforces quiz_pass rule before passing receipt exists', async () => {
      await expectError(
        'complete_lesson_v2 on quiz_pass lesson without passing receipt',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(`SELECT public.complete_lesson_v2('lesson-ai-quiz', 'op-complete-early');`),
          ),
        ['42501'],
        'quiz_required',
      );
    });

    test('D2-05. submit_quiz_verified grades all 7 types, creates atomic receipt+XP+lesson_completion, and replays idempotently', async () => {
      const clientAttemptId = 'att-a-perfect-1';
      const requestHash = sha256(PERFECT_SEVEN_ANSWERS);

      interface ReceiptPayload {
        status: string;
        receipt: {
          attemptId: string;
          clientAttemptId: string;
          accountId: string;
          quizId: string;
          quizVersion: number;
          requestHash: string;
          score: number;
          maxScore: number;
          percent: number;
          passPercent: number;
          passed: boolean;
          xpAwarded: number;
          lessonCompleted: boolean;
          outcomes: { questionId: string; correct: boolean; pointsAwarded: number; explanation: string | null }[];
        };
      }

      let firstOutcome!: ReceiptPayload;

      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const res = await tx.query<{ submit_quiz_verified: ReceiptPayload }>(
          `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, $1, $2, $3::jsonb);`,
          [clientAttemptId, requestHash, JSON.stringify(PERFECT_SEVEN_ANSWERS)],
        );
        firstOutcome = res.rows[0]!.submit_quiz_verified;
        assert.equal(firstOutcome.status, 'VERIFIED');
        assert.equal(firstOutcome.receipt.passed, true);
        assert.equal(firstOutcome.receipt.score, 90);
        assert.equal(firstOutcome.receipt.maxScore, 90);
        assert.equal(firstOutcome.receipt.percent, 100);
        assert.equal(firstOutcome.receipt.xpAwarded, 50);
        assert.equal(firstOutcome.receipt.lessonCompleted, true);
        assert.equal(firstOutcome.receipt.outcomes.length, 7);
        assert.ok(firstOutcome.receipt.outcomes.every((o) => o.correct));
        assert.equal(firstOutcome.receipt.outcomes.find((o) => o.questionId === 'q-single')?.explanation, 'Metinler token birimlerine ayrılır.');

        // Replay with SAME key + SAME hash -> identical stored receipt, zero extra attempts/XP
        const replayRes = await tx.query<{ submit_quiz_verified: ReceiptPayload }>(
          `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, $1, $2, $3::jsonb);`,
          [clientAttemptId, requestHash, JSON.stringify(PERFECT_SEVEN_ANSWERS)],
        );
        const replayOutcome = replayRes.rows[0]!.submit_quiz_verified;
        assert.equal(replayOutcome.receipt.attemptId, firstOutcome.receipt.attemptId);
        assert.equal(replayOutcome.receipt.xpAwarded, 50);

        // read_verified_receipt returns same receipt for owner
        const readRes = await tx.query<{ read_verified_receipt: ReceiptPayload['receipt'] | null }>(
          `SELECT public.read_verified_receipt($1);`,
          [clientAttemptId],
        );
        assert.equal(readRes.rows[0]?.read_verified_receipt?.attemptId, firstOutcome.receipt.attemptId);
        assert.equal(readRes.rows[0]?.read_verified_receipt?.outcomes.find((o) => o.questionId === 'q-single')?.explanation, 'Metinler token birimlerine ayrılır.');
      });

      // Verify exact row counts (1 attempt, 1 receipt, 7 answers, lesson completed, XP awarded once)
      const attempts = await db.query<{ count: number | string }>(
        `SELECT count(*) FROM public.quiz_attempts WHERE profile_id = $1;`,
        [IDS.studentA],
      );
      const receipts = await db.query<{ count: number | string }>(
        `SELECT count(*) FROM public.quiz_receipts WHERE profile_id = $1;`,
        [IDS.studentA],
      );
      const lessonStatus = await db.query<{ status: string }>(
        `SELECT status FROM public.lesson_progress WHERE profile_id = $1 AND lesson_id = 'lesson-ai-quiz';`,
        [IDS.studentA],
      );
      const xpRows = await db.query<{ event_key: string; amount: number }>(
        `SELECT event_key, amount FROM public.xp_transactions WHERE profile_id = $1 ORDER BY event_key;`,
        [IDS.studentA],
      );
      assert.equal(Number(attempts.rows[0]?.count), 1);
      assert.equal(Number(receipts.rows[0]?.count), 1);
      assert.equal(lessonStatus.rows[0]?.status, 'completed');
      // Expect quiz XP (50) + lesson XP (30) + achievement ach-quiz-master (40) + ach-first-lesson (25) + mission-daily-1 (20)
      assert.ok(xpRows.rows.some((r) => r.event_key === 'quiz:quiz-ai-basics:passed:v1' && r.amount === 50));
      assert.ok(xpRows.rows.some((r) => r.event_key === 'lesson:lesson-ai-quiz:done' && r.amount === 30));
      assert.ok(
        xpRows.rows.some((r) => r.event_key === 'achievement:ach-quiz-master' && r.amount === 40),
        'ach-quiz-master XP must be awarded in the same transaction as submit_quiz_verified',
      );

      const achRows = await db.query<{ achievement_id: string }>(
        `SELECT achievement_id FROM public.user_achievements WHERE profile_id = $1 ORDER BY achievement_id;`,
        [IDS.studentA],
      );
      assert.ok(
        achRows.rows.some((r) => r.achievement_id === 'ach-quiz-master'),
        'ach-quiz-master must unlock immediately when quiz_receipt is written before sync_achievements',
      );

      // Replay with SAME key + DIFFERENT hash -> CONFLICT (23505 attempt_payload_conflict)
      await expectError(
        'same clientAttemptId with altered payload hash',
        () =>
          withRole(db, 'authenticated', IDS.studentA, (tx) =>
            tx.query(
              `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, $1, $2, $3::jsonb);`,
              [clientAttemptId, sha256(FAILING_SEVEN_ANSWERS), JSON.stringify(FAILING_SEVEN_ANSWERS)],
            ),
          ),
        ['23505'],
        'attempt_payload_conflict',
      );

      // Student B cannot read Student A's receipt
      await withRole(db, 'authenticated', IDS.studentB, async (tx) => {
        const foreignReceipt = await tx.query<{ read_verified_receipt: unknown }>(
          `SELECT public.read_verified_receipt($1);`,
          [clientAttemptId],
        );
        assert.equal(foreignReceipt.rows[0]?.read_verified_receipt, null);
      });
    });

    test('D2-06. Distinct legitimate retake preserves attempt history without farming duplicate XP', async () => {
      const attempt2Id = 'att-a-retake-2';
      const requestHash = sha256(PERFECT_SEVEN_ANSWERS);

      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const res = await tx.query<{ submit_quiz_verified: { receipt: { xpAwarded: number; passed: boolean } } }>(
          `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, $1, $2, $3::jsonb);`,
          [attempt2Id, requestHash, JSON.stringify(PERFECT_SEVEN_ANSWERS)],
        );
        assert.equal(res.rows[0]?.submit_quiz_verified.receipt.passed, true);
        assert.equal(res.rows[0]?.submit_quiz_verified.receipt.xpAwarded, 0);
      });

      const attempts = await db.query<{ count: number | string }>(
        `SELECT count(*) FROM public.quiz_attempts WHERE profile_id = $1 AND quiz_id = 'quiz-ai-basics';`,
        [IDS.studentA],
      );
      const quizXpCount = await db.query<{ count: number | string }>(
        `SELECT count(*) FROM public.xp_transactions WHERE profile_id = $1 AND event_key = 'quiz:quiz-ai-basics:passed:v1';`,
        [IDS.studentA],
      );
      assert.equal(Number(attempts.rows[0]?.count), 2);
      assert.equal(Number(quizXpCount.rows[0]?.count), 1);
    });

    test('D2-07. Concurrent in_progress claim returns PENDING_REMOTE and image point mode scores accurately', async () => {
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        await tx.query(`SELECT public.enroll_in_course_v2('course-rn-201', 'op-enroll-rn-1');`);
      });

      // Simulate an in_progress claim already held in quiz_attempts
      const inFlightId = 'att-a-inflight-1';
      const pointPayload = {
        'q-image-point': { type: 'image', selection: { kind: 'point', xNorm: 0.52, yNorm: 0.49 } },
      };
      const pointHash = sha256(pointPayload);

      await db.query(
        `INSERT INTO public.quiz_attempts (profile_id, quiz_id, quiz_version, client_attempt_id, request_hash, status)
         VALUES ($1, 'quiz-rn-point', 1, $2, $3, 'in_progress');`,
        [IDS.studentA, inFlightId, pointHash],
      );

      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const pendingRes = await tx.query<{
          submit_quiz_verified: { status: string; clientAttemptId: string; reason: string };
        }>(
          `SELECT public.submit_quiz_verified('quiz-rn-point', 1, $1, $2, $3::jsonb);`,
          [inFlightId, pointHash, JSON.stringify(pointPayload)],
        );
        assert.equal(pendingRes.rows[0]?.submit_quiz_verified.status, 'PENDING_REMOTE');
        assert.equal(pendingRes.rows[0]?.submit_quiz_verified.reason, 'attempt_in_progress');
      });

      // Clean up simulated row and run real point-mode submission (hit + miss)
      await db.query(`DELETE FROM public.quiz_attempts WHERE client_attempt_id = $1;`, [inFlightId]);

      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const hit = await tx.query<{ submit_quiz_verified: { receipt: { passed: boolean; score: number } } }>(
          `SELECT public.submit_quiz_verified('quiz-rn-point', 1, 'att-pt-hit', $1, $2::jsonb);`,
          [pointHash, JSON.stringify(pointPayload)],
        );
        assert.equal(hit.rows[0]?.submit_quiz_verified.receipt.passed, true);
        assert.equal(hit.rows[0]?.submit_quiz_verified.receipt.score, 20);

        const missPayload = {
          'q-image-point': { type: 'image', selection: { kind: 'point', xNorm: 0.9, yNorm: 0.9 } },
        };
        const miss = await tx.query<{ submit_quiz_verified: { receipt: { passed: boolean; score: number } } }>(
          `SELECT public.submit_quiz_verified('quiz-rn-point', 1, 'att-pt-miss', $1, $2::jsonb);`,
          [sha256(missPayload), JSON.stringify(missPayload)],
        );
        assert.equal(miss.rows[0]?.submit_quiz_verified.receipt.passed, false);
        assert.equal(miss.rows[0]?.submit_quiz_verified.receipt.score, 0);
      });
    });

    test('D2-08. Failure mid-transaction rolls back quiz_attempts, quiz_answers, quiz_receipts, and XP atomically', async () => {
      // Inject a temporary failing trigger on quiz_receipts to prove full transaction rollback
      await db.exec(`
        CREATE OR REPLACE FUNCTION public.test_fail_receipt_insert()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'simulated_mid_tx_failure' USING ERRCODE = 'P0001';
        END;
        $$;
        CREATE TRIGGER trg_test_fail_receipt
          BEFORE INSERT ON public.quiz_receipts
          FOR EACH ROW EXECUTE FUNCTION public.test_fail_receipt_insert();
      `);

      const rollbackAttemptId = 'att-b-rollback-1';
      const hash = sha256(PERFECT_SEVEN_ANSWERS);

      await withRole(db, 'authenticated', IDS.studentB, async (tx) => {
        await tx.query(`SELECT public.enroll_in_course_v2('course-ai-101', 'op-enroll-b-1');`);
      });

      await expectError(
        'mid-transaction failure rolls back all writes',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(
              `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, $1, $2, $3::jsonb);`,
              [rollbackAttemptId, hash, JSON.stringify(PERFECT_SEVEN_ANSWERS)],
            ),
          ),
        ['P0001'],
        'simulated_mid_tx_failure',
      );

      // Remove temporary test trigger
      await db.exec(`
        DROP TRIGGER IF EXISTS trg_test_fail_receipt ON public.quiz_receipts;
        DROP FUNCTION IF EXISTS public.test_fail_receipt_insert();
      `);

      // Student B must have ZERO partial rows in attempts, answers, receipts, lesson_progress, or xp_transactions
      const partialAttempts = await db.query<{ count: number | string }>(
        `SELECT count(*) FROM public.quiz_attempts WHERE profile_id = $1;`,
        [IDS.studentB],
      );
      const partialXp = await db.query<{ count: number | string }>(
        `SELECT count(*) FROM public.xp_transactions WHERE profile_id = $1;`,
        [IDS.studentB],
      );
      const partialLesson = await db.query<{ count: number | string }>(
        `SELECT count(*) FROM public.lesson_progress WHERE profile_id = $1 AND lesson_id = 'lesson-ai-quiz';`,
        [IDS.studentB],
      );
      assert.equal(Number(partialAttempts.rows[0]?.count), 0);
      assert.equal(Number(partialXp.rows[0]?.count), 0);
      assert.equal(Number(partialLesson.rows[0]?.count), 0);
    });

    test('D2-09. complete_lesson_v2, save_video_position_v2, and set_bookmark_v2 concurrency & idempotency', async () => {
      // 1. save_video_position_v2: newer revision wins (even backward seek); stale revision ignored; never completes lesson
      await withRole(db, 'authenticated', IDS.studentB, async (tx) => {
        const v1 = await tx.query<{ position_seconds: number; revision: number; status: string }>(
          `SELECT position_seconds, revision, status FROM public.save_video_position_v2('lesson-ai-intro', 120, 2, '{"speed":1.0}'::jsonb);`,
        );
        assert.equal(v1.rows[0]?.position_seconds, 120);
        assert.equal(v1.rows[0]?.revision, 2);
        assert.equal(v1.rows[0]?.status, 'in_progress');

        // Legitimate backward seek at higher revision=3 wins
        const v2 = await tx.query<{ position_seconds: number; revision: number; status: string }>(
          `SELECT position_seconds, revision, status FROM public.save_video_position_v2('lesson-ai-intro', 45, 3, '{"speed":1.5}'::jsonb);`,
        );
        assert.equal(v2.rows[0]?.position_seconds, 45);
        assert.equal(v2.rows[0]?.revision, 3);
        assert.equal(v2.rows[0]?.status, 'in_progress');

        // Stale revision=2 arriving late MUST NOT overwrite position_seconds=45
        const stale = await tx.query<{ position_seconds: number; revision: number }>(
          `SELECT position_seconds, revision FROM public.save_video_position_v2('lesson-ai-intro', 999, 2, NULL);`,
        );
        assert.equal(stale.rows[0]?.position_seconds, 45);
        assert.equal(stale.rows[0]?.revision, 3);

        // 2. complete_lesson_v2 on view lesson -> awards XP once; replay same opId -> idempotent; replay new opId -> alreadyCompleted=true, xpAwarded=0
        const comp1 = await tx.query<{
          complete_lesson_v2: { xpAwarded: number; alreadyCompleted: boolean; courseProgress: { completedLessons: number } };
        }>(`SELECT public.complete_lesson_v2('lesson-ai-intro', 'op-comp-b-1');`);
        assert.equal(comp1.rows[0]?.complete_lesson_v2.xpAwarded, 15);
        assert.equal(comp1.rows[0]?.complete_lesson_v2.alreadyCompleted, false);
        assert.equal(comp1.rows[0]?.complete_lesson_v2.courseProgress.completedLessons, 1);

        const compReplay = await tx.query<{
          complete_lesson_v2: { xpAwarded: number; alreadyCompleted: boolean };
        }>(`SELECT public.complete_lesson_v2('lesson-ai-intro', 'op-comp-b-1');`);
        assert.equal(compReplay.rows[0]?.complete_lesson_v2.xpAwarded, 15);

        const comp2 = await tx.query<{
          complete_lesson_v2: { xpAwarded: number; alreadyCompleted: boolean };
        }>(`SELECT public.complete_lesson_v2('lesson-ai-intro', 'op-comp-b-2');`);
        assert.equal(comp2.rows[0]?.complete_lesson_v2.alreadyCompleted, true);
        assert.equal(comp2.rows[0]?.complete_lesson_v2.xpAwarded, 0);

        // Video update on already completed lesson NEVER downgrades 'completed'
        const afterCompVid = await tx.query<{ status: string }>(
          `SELECT status FROM public.save_video_position_v2('lesson-ai-intro', 10, 4, NULL);`,
        );
        assert.equal(afterCompVid.rows[0]?.status, 'completed');

        // 3. set_bookmark_v2: desired state + optimistic concurrency + idempotency
        const bm1 = await tx.query<{ bookmarked: boolean; revision: number }>(
          `SELECT bookmarked, revision FROM public.set_bookmark_v2('course', 'course-ai-101', true, 0, 'op-bm-b-1');`,
        );
        assert.equal(bm1.rows[0]?.bookmarked, true);
        assert.equal(bm1.rows[0]?.revision, 1);

        // Replay same operationId returns same state without conflict
        const bmReplay = await tx.query<{ bookmarked: boolean; revision: number }>(
          `SELECT bookmarked, revision FROM public.set_bookmark_v2('course', 'course-ai-101', true, 0, 'op-bm-b-1');`,
        );
        assert.equal(bmReplay.rows[0]?.bookmarked, true);
        assert.equal(bmReplay.rows[0]?.revision, 1);
      });

      // Stale expectedRevision=0 with new operationId raises revision_conflict (40001)
      await expectError(
        'set_bookmark_v2 stale expectedRevision conflict',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(
              `SELECT public.set_bookmark_v2('course', 'course-ai-101', false, 0, 'op-bm-b-stale');`,
            ),
          ),
        ['40001'],
        'revision_conflict',
      );
    });

    test('D2-10. Failed quiz awards zero XP & keeps lesson incomplete; bounds/operation conflicts rejected', async () => {
      // Cardinality violation (< minSelections) rejected with 22023
      const badBoundsAnswers = {
        ...FAILING_SEVEN_ANSWERS,
        'q-multiple': { type: 'multiple', selectedOptionIds: ['ao-mult-1'] },
      };
      await expectError(
        'multiple selection below minSelections',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(
              `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, 'att-b-bad-bounds', $1, $2::jsonb);`,
              [sha256(badBoundsAnswers), JSON.stringify(badBoundsAnswers)],
            ),
          ),
        ['22023'],
        'invalid_multiple_selection_bounds',
      );

      await withRole(db, 'authenticated', IDS.studentB, async (tx) => {
        const failRes = await tx.query<{
          submit_quiz_verified: {
            status: string;
            receipt: { passed: boolean; score: number; xpAwarded: number; lessonCompleted: boolean };
          };
        }>(
          `SELECT public.submit_quiz_verified('quiz-ai-basics', 1, 'att-b-fail-1', $1, $2::jsonb);`,
          [sha256(FAILING_SEVEN_ANSWERS), JSON.stringify(FAILING_SEVEN_ANSWERS)],
        );
        assert.equal(failRes.rows[0]?.submit_quiz_verified.status, 'VERIFIED');
        assert.equal(failRes.rows[0]?.submit_quiz_verified.receipt.passed, false);
        assert.equal(failRes.rows[0]?.submit_quiz_verified.receipt.score, 0);
        assert.equal(failRes.rows[0]?.submit_quiz_verified.receipt.xpAwarded, 0);
        assert.equal(failRes.rows[0]?.submit_quiz_verified.receipt.lessonCompleted, false);
      });

      const lessonB = await db.query<{ count: number | string }>(
        `SELECT count(*) FROM public.lesson_progress WHERE profile_id = $1 AND lesson_id = 'lesson-ai-quiz' AND status = 'completed';`,
        [IDS.studentB],
      );
      assert.equal(Number(lessonB.rows[0]?.count), 0);

      // Reusing op-comp-b-1 with a different lesson_id raises 23505 operation_payload_conflict
      await expectError(
        'complete_lesson_v2 operation_id reused with different lesson_id',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(`SELECT public.complete_lesson_v2('lesson-ai-quiz', 'op-comp-b-1');`),
          ),
        ['23505'],
        'operation_payload_conflict',
      );

      // Verify 0006 and 0008 migrations are re-runnable idempotently
      await db.exec(
        fs.readFileSync(path.join(MIGRATIONS_DIR, '0006_quiz_receipts_and_atomic_rpcs.sql'), 'utf8'),
      );
      await db.exec(
        fs.readFileSync(
          path.join(MIGRATIONS_DIR, '0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql'),
          'utf8',
        ),
      );
    });

    test('D2-11. mark_lesson_started_v2 idempotency, conflict guard, enrollment check, and revision handoff to save_video_position_v2', async () => {
      await expectError(
        'anon mark_lesson_started_v2 rejected',
        () =>
          withRole(db, 'anon', null, (tx) =>
            tx.query(`SELECT public.mark_lesson_started_v2('lesson-rn-intro', 'op-start-anon');`),
          ),
        ['42501', '28000'],
      );

      await expectError(
        'unenrolled student-b mark_lesson_started_v2 rejected',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(`SELECT public.mark_lesson_started_v2('lesson-rn-intro', 'op-start-b-unauth');`),
          ),
        ['42501'],
        'not_enrolled',
      );

      await expectError(
        'unpublished lesson mark_lesson_started_v2 rejected',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(`SELECT public.mark_lesson_started_v2('lesson-draft-1', 'op-start-b-draft');`),
          ),
        ['P0002'],
        'lesson_not_found',
      );

      await withRole(db, 'authenticated', IDS.studentB, async (tx) => {
        await tx.query(`SELECT public.enroll_in_course_v2('course-rn-201', 'op-enroll-b-rn');`);

        const started = await tx.query<{
          status: string;
          revision: number;
          operation_id: string | null;
        }>(
          `SELECT status, revision, operation_id FROM public.mark_lesson_started_v2('lesson-rn-intro', 'op-start-b-rn-1');`,
        );
        assert.equal(started.rows[0]?.status, 'in_progress');
        assert.equal(started.rows[0]?.revision, 1);
        assert.equal(started.rows[0]?.operation_id, 'op-start-b-rn-1');

        // Idempotent replay with same operation_id returns same revision=1 without bumping revision
        const replayed = await tx.query<{ status: string; revision: number }>(
          `SELECT status, revision FROM public.mark_lesson_started_v2('lesson-rn-intro', 'op-start-b-rn-1');`,
        );
        assert.equal(replayed.rows[0]?.status, 'in_progress');
        assert.equal(replayed.rows[0]?.revision, 1);

        // Immediate save_video_position_v2(revision + 1) succeeds on first attempt
        const saved = await tx.query<{ position_seconds: number; revision: number }>(
          `SELECT position_seconds, revision FROM public.save_video_position_v2('lesson-rn-intro', 77, $1, '{"speed":1.25}'::jsonb);`,
          [(started.rows[0]?.revision ?? 0) + 1],
        );
        assert.equal(saved.rows[0]?.position_seconds, 77);
        assert.equal(saved.rows[0]?.revision, 2);

        // Late replay of mark_lesson_started_v2 with same operation_id preserves revision=2 & position=77
        const lateReplay = await tx.query<{ position_seconds: number; revision: number }>(
          `SELECT position_seconds, revision FROM public.mark_lesson_started_v2('lesson-rn-intro', 'op-start-b-rn-1');`,
        );
        assert.equal(lateReplay.rows[0]?.position_seconds, 77);
        assert.equal(lateReplay.rows[0]?.revision, 2);
      });

      // Reusing same operation_id with a different lesson_id must raise 23505 conflict
      await expectError(
        'mark_lesson_started_v2 operation_id reused with different lesson_id',
        () =>
          withRole(db, 'authenticated', IDS.studentB, (tx) =>
            tx.query(`SELECT public.mark_lesson_started_v2('lesson-ai-intro', 'op-start-b-rn-1');`),
          ),
        ['23505'],
        'operation_payload_conflict',
      );
    });

    test('D2-12. study minutes v2 commits once and rejects invalid or conflicting replay', async () => {
      await db.query(`UPDATE public.user_preferences SET tz = 'Europe/Istanbul' WHERE profile_id = $1`, [IDS.studentA]);
      const before = await db.query<{ count: string }>(`SELECT count(*) FROM public.learning_activity WHERE profile_id = $1 AND type = 'study_session'`, [IDS.studentA]);
      const streakBefore = await db.query<{ minutes: number }>(`SELECT minutes FROM public.streak_days WHERE profile_id = $1 AND day = (now() AT TIME ZONE 'Europe/Istanbul')::date`, [IDS.studentA]);
      const first = await withRole(db, 'authenticated', IDS.studentA, async (tx) =>
        (await tx.query<{ result: Record<string, unknown> }>(`SELECT public.record_study_minutes_v2(7, 'study-op-test') AS result`)).rows[0]!.result);
      const replay = await withRole(db, 'authenticated', IDS.studentA, async (tx) =>
        (await tx.query<{ result: Record<string, unknown> }>(`SELECT public.record_study_minutes_v2(7, 'study-op-test') AS result`)).rows[0]!.result);
      assert.deepEqual(replay, first);
      const after = await db.query<{ count: string }>(`SELECT count(*) FROM public.learning_activity WHERE profile_id = $1 AND type = 'study_session'`, [IDS.studentA]);
      assert.equal(Number(after.rows[0]?.count) - Number(before.rows[0]?.count), 1);
      const activity = await db.query<{ minutes: number; day: string; tz: string }>(`SELECT minutes, day::text, tz FROM public.learning_activity WHERE profile_id = $1 AND type = 'study_session' ORDER BY created_at DESC LIMIT 1`, [IDS.studentA]);
      assert.equal(activity.rows[0]?.minutes, 7);
      assert.equal(activity.rows[0]?.tz, 'Europe/Istanbul');
      const streak = await db.query<{ minutes: number }>(`SELECT minutes FROM public.streak_days WHERE profile_id = $1 AND day = (now() AT TIME ZONE 'Europe/Istanbul')::date`, [IDS.studentA]);
      assert.equal(streak.rows[0]?.minutes, first.today_minutes);
      assert.equal((streak.rows[0]?.minutes ?? 0) - (streakBefore.rows[0]?.minutes ?? 0), 7);
      await expectError('study payload conflict', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.record_study_minutes_v2(8, 'study-op-test')`)), ['23505'], 'operation_payload_conflict');
      for (const value of [0, 61]) await expectError('study invalid minutes', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.record_study_minutes_v2($1, 'invalid-study')`, [value])), ['22023']);
      await expectError('study missing operation', () => withRole(db, 'authenticated', IDS.studentA, (tx) => tx.query(`SELECT public.record_study_minutes_v2(7, '')`)), ['22023']);
      await expectError('anonymous study', () => withRole(db, 'anon', null, (tx) => tx.query(`SELECT public.record_study_minutes_v2(7, 'anon-study')`)), ['42501']);
      await withRole(db, 'authenticated', IDS.studentB, (tx) => tx.query(`SELECT public.record_study_minutes_v2(7, 'study-op-test')`));
      const own = await db.query<{ count: string }>(`SELECT count(*) FROM public.operation_idempotency WHERE operation_id = 'study-op-test' AND profile_id IN ($1, $2)`, [IDS.studentA, IDS.studentB]);
      assert.equal(Number(own.rows[0]?.count), 2);
    });

    test('D2-13. verified lesson video versions are service-registered, immutable, pinned, and enrollment-scoped', async () => {
      await db.exec(`
        INSERT INTO public.courses (id, slug, title, published)
        VALUES ('course-video-contract', 'video-contract', 'Video Contract', true);
        INSERT INTO public.course_modules (id, course_id, name, position)
        VALUES ('module-video-contract', 'course-video-contract', 'Video Contract', 1);
        INSERT INTO public.lessons (id, module_id, title, type, estimated_minutes, completion_rule, position)
        VALUES ('lesson-video-contract', 'module-video-contract', 'Video Contract', 'video', 10, 'view', 1);
        INSERT INTO public.enrollments (profile_id, course_id)
        VALUES ('${IDS.studentA}', 'course-video-contract');

        INSERT INTO storage.objects (id, bucket_id, name, metadata)
        VALUES
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'lesson-media', 'course-video-contract/lesson-video-contract/v1.mp4', '{"mimetype":"video/mp4","size":4096}'::jsonb),
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'lesson-media', 'course-video-contract/lesson-video-contract/v2.mp4', '{"mimetype":"video/mp4","size":8192}'::jsonb),
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'lesson-media', 'course-video-contract/other-lesson/wrong.mp4', '{"mimetype":"video/mp4","size":4096}'::jsonb),
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'lesson-media', 'course-video-contract/lesson-video-contract/wrong-size.mp4', '{"mimetype":"video/mp4","size":9000}'::jsonb),
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5', 'lesson-media', 'course-video-contract/lesson-video-contract/wrong-mime.mp4', '{"mimetype":"application/pdf","size":4096}'::jsonb),
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6', 'course-covers', 'course-video-contract/lesson-video-contract/wrong-bucket.mp4', '{"mimetype":"video/mp4","size":4096}'::jsonb),
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7', 'lesson-media', 'course-rn-201/lesson-rn-intro/not-a-video.mp4', '{"mimetype":"video/mp4","size":4096}'::jsonb);
      `);

      const register = (args: {
        readonly registrationId: string;
        readonly objectId: string;
        readonly objectPath: string;
        readonly sha256: string;
        readonly byteSize?: number;
        readonly durationMs?: number;
        readonly lessonId?: string;
      }) => withRole(db, 'service_role', null, (tx) => tx.query<{
        version: number;
        is_current: boolean;
      }>(
        `SELECT version, is_current FROM public.register_verified_lesson_video_version($1, $2, $3, $4, $5, $6, $7);`,
        [args.lessonId ?? 'lesson-video-contract', args.registrationId, args.objectId, args.objectPath, args.sha256, args.byteSize ?? 4096, args.durationMs ?? 420000],
      ));

      const v1Args = {
        registrationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
        objectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        objectPath: 'course-video-contract/lesson-video-contract/v1.mp4',
        sha256: 'a'.repeat(64),
      };

      for (const role of ['anon', 'authenticated'] as const) {
        const userId = role === 'authenticated' ? IDS.admin : null;
        await expectError(
          `${role} cannot register trusted video metadata`,
          () => withRole(db, role, userId, (tx) => tx.query(
            `SELECT * FROM public.register_verified_lesson_video_version($1, $2, $3, $4, $5, $6, $7);`,
            ['lesson-video-contract', v1Args.registrationId, v1Args.objectId, v1Args.objectPath, v1Args.sha256, 4096, 420000],
          )),
          ['42501'],
        );
      }

      await expectError(
        'authenticated cannot directly insert verified metadata',
        () => withRole(db, 'authenticated', IDS.admin, (tx) => tx.query(
          `INSERT INTO public.lesson_video_versions (lesson_id, version, registration_id, storage_object_id, bucket_id, object_path, mime_type, sha256, byte_size, duration_ms, storage_updated_at)
           VALUES ('lesson-video-contract', 1, $1, $2, 'lesson-media', $3, 'video/mp4', $4, 4096, 420000, now());`,
          [v1Args.registrationId, v1Args.objectId, v1Args.objectPath, v1Args.sha256],
        )),
        ['42501'],
      );

      await expectError('registration requires existing Storage object', () => register({
        ...v1Args,
        objectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
      }), ['P0002'], 'storage_object_not_found');
      await expectError('registration requires exact lesson folder identity', () => register({
        ...v1Args,
        registrationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
        objectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
        objectPath: 'course-video-contract/other-lesson/wrong.mp4',
      }), ['22023'], 'storage_path_lesson_mismatch');
      await expectError('registration requires the supported private bucket', () => register({
        ...v1Args,
        registrationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
        objectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
        objectPath: 'course-video-contract/lesson-video-contract/wrong-bucket.mp4',
      }), ['22023'], 'invalid_video_storage_object');
      await expectError('registration checks Storage byte metadata', () => register({
        ...v1Args,
        registrationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4',
        objectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
        objectPath: 'course-video-contract/lesson-video-contract/wrong-size.mp4',
      }), ['22023'], 'storage_object_metadata_mismatch');
      await expectError('registration checks video MIME metadata', () => register({
        ...v1Args,
        registrationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5',
        objectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
        objectPath: 'course-video-contract/lesson-video-contract/wrong-mime.mp4',
      }), ['22023'], 'storage_object_metadata_mismatch');
      await expectError('registration only targets video lessons', () => register({
        ...v1Args,
        registrationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb6',
        objectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
        objectPath: 'course-rn-201/lesson-rn-intro/not-a-video.mp4',
        lessonId: 'lesson-rn-intro',
      }), ['22023'], 'lesson_is_not_video');
      await expectError('registration rejects malformed SHA-256', () => register({
        ...v1Args,
        sha256: 'not-a-hash',
      }), ['22023'], 'invalid_video_measurements');
      await expectError('registration rejects out-of-range measurements', () => register({
        ...v1Args,
        byteSize: 104857601,
      }), ['22023'], 'invalid_video_measurements');
      await expectError('registration rejects non-positive duration', () => register({
        ...v1Args,
        durationMs: 0,
      }), ['22023'], 'invalid_video_measurements');

      const v1 = await register(v1Args);
      assert.equal(v1.rows[0]?.version, 1);
      assert.equal(v1.rows[0]?.is_current, true);
      const v1Replay = await register(v1Args);
      assert.deepEqual(v1Replay.rows[0], v1.rows[0]);
      await expectError('registration key cannot be reused with different measurements', () => register({
        ...v1Args,
        sha256: 'c'.repeat(64),
      }), ['23505'], 'registration_payload_conflict');

      const v2Args = {
        registrationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb7',
        objectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        objectPath: 'course-video-contract/lesson-video-contract/v2.mp4',
        sha256: 'b'.repeat(64),
        byteSize: 8192,
      };
      const v2 = await register(v2Args);
      assert.equal(v2.rows[0]?.version, 2);
      assert.equal(v2.rows[0]?.is_current, true);
      const versions = await db.query<{ version: number; is_current: boolean }>(
        `SELECT version, is_current FROM public.lesson_video_versions WHERE lesson_id = 'lesson-video-contract' ORDER BY version;`,
      );
      assert.deepEqual(versions.rows, [
        { version: 1, is_current: false },
        { version: 2, is_current: true },
      ]);

      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const rows = await tx.query<{ version: number; is_current: boolean }>(
          `SELECT version, is_current FROM public.lesson_video_versions WHERE lesson_id = 'lesson-video-contract' ORDER BY version;`,
        );
        assert.deepEqual(rows.rows, [{ version: 2, is_current: true }]);
      });
      await withRole(db, 'authenticated', IDS.studentB, async (tx) => {
        const rows = await tx.query(`SELECT * FROM public.lesson_video_versions WHERE lesson_id = 'lesson-video-contract';`);
        assert.equal(rows.rows.length, 0);
      });
      await withRole(db, 'authenticated', IDS.admin, async (tx) => {
        const rows = await tx.query<{ version: number }>(
          `SELECT version FROM public.lesson_video_versions WHERE lesson_id = 'lesson-video-contract' ORDER BY version;`,
        );
        assert.deepEqual(rows.rows.map((row) => row.version), [1, 2]);
      });

      await expectError(
        'stored version metadata is immutable even to table owner updates',
        () => db.query(`UPDATE public.lesson_video_versions SET sha256 = repeat('c', 64) WHERE version = 2 AND lesson_id = 'lesson-video-contract';`),
        ['55000'],
        'lesson_video_version_immutable',
      );

      await db.query(
        `UPDATE storage.objects SET metadata = '{"mimetype":"video/mp4","size":8192}'::jsonb, updated_at = clock_timestamp()
         WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';`,
      );
      await withRole(db, 'authenticated', IDS.studentA, async (tx) => {
        const rows = await tx.query(`SELECT * FROM public.lesson_video_versions WHERE lesson_id = 'lesson-video-contract';`);
        assert.equal(rows.rows.length, 0, 'replaced Storage object identity must hide the pinned metadata');
      });
    });

    let passed = 0;
    for (const tc of tests) {
      await tc.run();
      passed++;
      console.log(`PASS: ${tc.name}`);
    }
    console.log(`D2 TRANSACTIONS SUITE PASSED (${passed}/${tests.length})`);
    return passed;
  } finally {
    await db.close();
  }
}

if (require.main === module) {
  runD2TransactionTests().catch((err) => {
    console.error('D2 TEST SUITE FAILED:', err);
    process.exit(1);
  });
}
