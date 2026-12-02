import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';
import { openLocalAuthority } from '@/storage/authority/database';
import { AUTHORITY_MIGRATIONS, migrateAuthority } from '@/storage/authority/migrations';
import { loadValidatedAuthorityManifests } from '@/storage/authority/seed';
import { LessonBlockManifestSchema, validateCatalogManifests } from '../../content/catalog.schema';

/** oEmbed-verified on 2026-11-29: HTTP 200, title + author confirmed per video ID. */
const EXPECTED_YOUTUBE_BLOCKS: Readonly<Record<string, { readonly videoId: string; readonly title: string }>> = {
  'lesson-beun-python-m1-l2': { videoId: '8DvywoWv6fI', title: 'Python for Everybody - Full University Python Course' },
  'lesson-beun-python-m2-l2': { videoId: '193FHDiyU7o', title: "Python'da For Döngüleri (Bilgisayar Proglamlama / Python Dilinde Programlama)" },
  'lesson-beun-python-m3-l2': { videoId: 'zZnahp1th0g', title: 'Fibonacci Fonksiyonu ile Alıştırma (Bilgisayar Proglamlama / Python Dilinde Programlama)' },
  'lesson-beun-web-m1-l2': { videoId: 'pQN-pnXPaVg', title: 'HTML Full Course - Build a Website Tutorial' },
  'lesson-beun-web-m2-l2': { videoId: 'xuFkgC8K-zQ', title: 'CSS Kutu Modeli (Bilgisayar Programlama)' },
  'lesson-beun-web-m3-l2': { videoId: '5fb2aPlgoys', title: 'JavaScript DOM Manipulation – Full Course for Beginners' },
  'lesson-beun-sql-m1-l2': { videoId: 'HXV3zeQKqGY', title: 'SQL Tutorial - Full Database Course for Beginners' },
  'lesson-beun-sql-m2-l2': { videoId: '7S_tz1z_5bA', title: 'SQL Course for Beginners [Full Course]' },
  'lesson-beun-sql-m3-l2': { videoId: 'AcqtAEzuoj0', title: 'Database Transactions (ACID)' },
  'lesson-beun-sec-m1-l2': { videoId: 'XXrbut5xRbE', title: 'How to Make Strong Passwords! (We Can Secure Our World)' },
  'lesson-beun-sec-m2-l2': { videoId: 'sg0kQYvTlnc', title: 'How to Avoid Phishing! (We Can Secure Our World)' },
  'lesson-beun-sec-m3-l2': { videoId: 'WJzsX32qMJY', title: '3\u20112\u20111 Backup Rule Explained: Protect Your Data from Disaster' },
  'lesson-beun-ai-m1-l2': { videoId: '4RixMPF4xis', title: 'AI vs Machine Learning' },
  'lesson-beun-ai-m2-l2': { videoId: '0RT2Q0qwXSA', title: 'Overfitting, Underfitting, and Bad Data Are Ruining Your Predictive Models' },
  'lesson-beun-ai-m3-l2': { videoId: 'ZFKvTIADp0k', title: 'Tuning Your AI Model to Reduce Hallucinations' },
};

/** Learner-owned tables added by migration v4; their presence proves the personal-data migration ran. */
const V4_PERSONAL_TABLES = [
  'local_course_bookmarks',
  'local_lesson_notes',
  'local_notifications',
  'local_profile_preferences',
] as const;

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  'isCorrect', 'is_correct', 'matchKey', 'match_key', 'correctExplanation', 'distractorRationales',
  'compiledExplanation', 'acceptedAnswers', 'correctOptionId', 'correctOptionIds', 'targetRegionId', 'answer',
]);

function collectKeys(value: unknown, into: Set<string>): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item) => collectKeys(item, into));
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    into.add(key);
    collectKeys(child, into);
  }
}

describe('local authority content, quiz integrity, and YouTube blocks', () => {
  type Authority = Awaited<ReturnType<typeof openLocalAuthority>>;
  type NodeDriver = Awaited<ReturnType<typeof NodeSqliteDriver.open>>;

  let directory: string;
  let file: string;
  const authorities: Authority[] = [];
  const drivers: NodeDriver[] = [];

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-authority-content-'));
    file = path.join(directory, 'beun_academy_local.db');
  });

  afterEach(async () => {
    // Close every handle even when an assertion failed mid-test; otherwise Windows keeps
    // the temp database files locked and the removal below fails with EPERM.
    await Promise.allSettled(authorities.splice(0).map((authority) => authority.close()));
    await Promise.allSettled(drivers.splice(0).map((driver) => driver.close()));
    // Node retries EBUSY/EPERM/ENOTEMPTY removals with the given backoff.
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  async function openAuthority(): Promise<Authority> {
    const authority = await openLocalAuthority(
      file,
      { openDriver: NodeSqliteDriver.open },
    );
    authorities.push(authority);
    return authority;
  }

  function trackDriver(driver: NodeDriver): NodeDriver {
    drivers.push(driver);
    return driver;
  }

  async function createStudent(authority: Awaited<ReturnType<typeof openLocalAuthority>>, id: string): Promise<void> {
    await authority.transaction(async (tx) => {
      await tx.run('INSERT INTO local_accounts (id, normalized_email, created_at) VALUES (?, ?, ?)', [id, `${id}@example.test`, '2026-01-01T00:00:00.000Z']);
      await tx.run('INSERT INTO local_profiles (id, display_name, created_at) VALUES (?, ?, ?)', [id, 'Student', '2026-01-01T00:00:00.000Z']);
      await tx.run('INSERT INTO local_roles (profile_id, role) VALUES (?, ?)', [id, 'student']);
    });
  }

  it('keeps the approved catalog counts and exactly 15 schema-valid, verified YouTube blocks on module practice lessons', () => {
    const manifests = loadValidatedAuthorityManifests();
    const report = validateCatalogManifests([...manifests]);
    expect(report.errors).toEqual([]);
    expect(report.valid).toBe(true);
    expect(report.stats).toMatchObject({
      courses: 5, modules: 15, lessons: 30, blocks: 466, quizzes: 15, questions: 60,
      answerOptions: 169, youtubeBlockCount: 15,
    });
    expect(report.stats.questionTypeCounts).toEqual({
      single: 15, multiple: 9, boolean: 10, fill: 9, ordering: 6, matching: 6, image: 5,
    });

    const found: Record<string, { videoId: string; title: string }> = {};
    for (const manifest of manifests) {
      for (const module of manifest.modules) {
        const youtubeBlocks = module.lessons.flatMap((lesson) => lesson.blocks.filter((block) => block.type === 'youtube'));
        expect(youtubeBlocks).toHaveLength(1);
        const practiceLesson = module.lessons[1]!;
        const block = practiceLesson.blocks.find((candidate) => candidate.type === 'youtube')!;
        expect(block.position).toBe(7);
        expect(block.id).toBe(`blk-beun-${manifest.course.id.split('-')[2]}-m${module.position}-l2-7`);
        expect(LessonBlockManifestSchema.safeParse(block).success).toBe(true);
        if (block.type !== 'youtube') throw new Error('unreachable');
        found[practiceLesson.id] = { videoId: block.payload.videoId, title: block.payload.title };
      }
    }
    expect(found).toEqual(EXPECTED_YOUTUBE_BLOCKS);
    expect(new Set(Object.values(found).map((entry) => entry.videoId)).size).toBe(15);

    const invalid = LessonBlockManifestSchema.safeParse({
      id: 'blk-invalid-youtube', type: 'youtube', position: 1, payload: { videoId: 'too-short', title: 'Video' },
    });
    expect(invalid.success).toBe(false);
  });

  it('seeds YouTube blocks idempotently, reads them back after reopen, and keeps the registered migration ledger integrity', async () => {
    const authority = await openAuthority();
    const first = await authority.seedContent();
    expect(first).toEqual({ categories: 5, courses: 5, modules: 15, lessons: 30, quizzes: 15, questions: 60 });
    await expect(authority.seedContent()).resolves.toEqual(first);

    const state = await authority.read(async (db) => ({
      blocks: await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_lesson_blocks'),
      youtube: await db.get<{ count: number }>("SELECT COUNT(*) AS count FROM local_lesson_blocks WHERE type = 'youtube'"),
      previewYoutube: await db.get<{ count: number }>(
        `SELECT COUNT(*) AS count FROM local_lesson_blocks b JOIN local_lessons l ON l.id = b.lesson_id
         WHERE b.type = 'youtube' AND l.preview = 1`,
      ),
      perModule: await db.all<{ module_id: string; count: number }>(
        `SELECT m.id AS module_id, COUNT(b.id) AS count FROM local_modules m
         JOIN local_lessons l ON l.module_id = m.id
         JOIN local_lesson_blocks b ON b.lesson_id = l.id AND b.type = 'youtube'
         GROUP BY m.id ORDER BY m.id`,
      ),
      youtubeBlocks: await db.all<{ lesson_id: string; lesson_position: number; payload_json: string }>(
        `SELECT l.id AS lesson_id, l.position AS lesson_position, b.payload_json FROM local_lesson_blocks b
         JOIN local_lessons l ON l.id = b.lesson_id WHERE b.type = 'youtube' ORDER BY l.id`,
      ),
      migrations: await db.all<{ version: number; name: string; checksum: string }>(
        'SELECT version, name, checksum FROM local_schema_migrations ORDER BY version',
      ),
      foreignKeys: await db.all('PRAGMA foreign_key_check'),
    }));
    expect(state.blocks?.count).toBe(466);
    expect(state.youtube?.count).toBe(15);
    expect(state.previewYoutube?.count).toBe(0);
    expect(state.perModule).toHaveLength(15);
    expect(state.perModule.every((row) => row.count === 1)).toBe(true);
    expect(state.migrations).toHaveLength(AUTHORITY_MIGRATIONS.length);
    expect(state.migrations).toEqual(
      AUTHORITY_MIGRATIONS.map(({ version, name, checksum }) => ({ version, name, checksum })),
    );
    expect(state.foreignKeys).toEqual([]);

    const payloads: Record<string, { videoId: string; title: string }> = {};
    for (const row of state.youtubeBlocks) {
      expect(row.lesson_position).toBe(2);
      const parsed = LessonBlockManifestSchema.safeParse({
        id: 'read-back-block', type: 'youtube', position: 1, payload: JSON.parse(row.payload_json),
      });
      expect(parsed.success).toBe(true);
      payloads[row.lesson_id] = JSON.parse(row.payload_json) as { videoId: string; title: string };
    }
    expect(payloads).toEqual(EXPECTED_YOUTUBE_BLOCKS);
    await authority.close();

    const reopened = await openAuthority();
    const reopenedCounts = await reopened.seedContent();
    expect(reopenedCounts).toEqual(first);
    const youtubeAfterReopen = await reopened.read((db) => db.get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM local_lesson_blocks WHERE type = 'youtube'",
    ));
    expect(youtubeAfterReopen?.count).toBe(15);
    await reopened.close();
  });

  it('adds youtube blocks to an already-seeded database without rewriting existing blocks', async () => {
    const authority = await openAuthority();
    const before = await authority.read((db) => db.all<{ id: string; position: number }>(
      "SELECT id, position FROM local_lesson_blocks WHERE type <> 'youtube' ORDER BY id",
    ));
    await authority.transaction((tx) => tx.run("DELETE FROM local_lesson_blocks WHERE type = 'youtube'"));
    await authority.seedContent();
    const after = await authority.read(async (db) => ({
      existing: await db.all<{ id: string; position: number }>(
        "SELECT id, position FROM local_lesson_blocks WHERE type <> 'youtube' ORDER BY id",
      ),
      youtube: await db.get<{ count: number }>("SELECT COUNT(*) AS count FROM local_lesson_blocks WHERE type = 'youtube'"),
    }));
    expect(after.existing).toEqual(before);
    expect(after.youtube?.count).toBe(15);
    await authority.close();
  });

  it('migrates the registered ledger idempotently and keeps quiz attempts keyed per profile operation', async () => {
    const driver = trackDriver(await NodeSqliteDriver.open(file));
    await migrateAuthority(driver);
    await migrateAuthority(driver);
    const ledger = await driver.all<{ version: number; name: string; checksum: string }>(
      'SELECT version, name, checksum FROM local_schema_migrations ORDER BY version',
    );
    expect(ledger).toHaveLength(AUTHORITY_MIGRATIONS.length);
    expect(ledger.map((row) => row.version)).toEqual(AUTHORITY_MIGRATIONS.map((migration) => migration.version));
    expect(ledger).toEqual(AUTHORITY_MIGRATIONS.map(({ version, name, checksum }) => ({ version, name, checksum })));
    const personalTables = await driver.all<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${V4_PERSONAL_TABLES.map(() => '?').join(', ')}) ORDER BY name`,
      V4_PERSONAL_TABLES,
    );
    expect(personalTables.map((row) => row.name)).toEqual([...V4_PERSONAL_TABLES]);
    const attemptColumns = await driver.all<{ name: string; pk: number }>('PRAGMA table_info(local_quiz_attempts)');
    expect(attemptColumns.filter((column) => column.pk > 0).map((column) => column.name).sort()).toEqual(['operation_id', 'profile_id']);
    expect((await driver.get<{ integrity_check: string }>('PRAGMA integrity_check'))?.integrity_check).toBe('ok');
    await driver.close();
  });

  it('stores private quiz keys separately and enforces the seven-type answer rules in SQLite', async () => {
    const authority = await openAuthority();
    const rows = await authority.read(async (db) => ({
      quizzes: await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_quizzes'),
      questions: await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_questions'),
      options: await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_private_answers'),
      details: await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_private_question_details'),
      questionColumns: await db.all<{ name: string }>('PRAGMA table_info(local_questions)'),
      questionsByType: await db.all<{ type: string; count: number }>(
        'SELECT type, COUNT(*) AS count FROM local_questions GROUP BY type ORDER BY type',
      ),
      questionRows: await db.all<{ id: string; type: string; payload_json: string; points: number }>(
        'SELECT id, type, payload_json, points FROM local_questions ORDER BY id',
      ),
      answerRows: await db.all<{ question_id: string; label: string; is_correct: number; match_key: string | null; position: number }>(
        'SELECT question_id, label, is_correct, match_key, position FROM local_private_answers ORDER BY question_id, position',
      ),
      detailsRows: await db.all<{ question_id: string; explanation: string }>(
        'SELECT question_id, explanation FROM local_private_question_details',
      ),
      leakedExplanationColumns: await db.all<{ name: string }>(
        "SELECT name FROM pragma_table_info('local_private_answers') WHERE name IN ('explanation', 'rationale')",
      ),
    }));
    expect(rows.quizzes?.count).toBe(15);
    expect(rows.questions?.count).toBe(60);
    expect(rows.options?.count).toBe(169);
    expect(rows.details?.count).toBe(60);
    expect(rows.questionColumns.some((column) => column.name === 'explanation')).toBe(false);
    expect(rows.leakedExplanationColumns).toEqual([]);
    expect(Object.fromEntries(rows.questionsByType.map((row) => [row.type, row.count]))).toEqual({
      single: 15, multiple: 9, boolean: 10, fill: 9, ordering: 6, matching: 6, image: 5,
    });

    const optionsByQuestion = new Map<string, typeof rows.answerRows>();
    for (const option of rows.answerRows) {
      const list = optionsByQuestion.get(option.question_id) ?? [];
      optionsByQuestion.set(option.question_id, [...list, option]);
    }
    const explanationByQuestion = new Map(rows.detailsRows.map((row) => [row.question_id, row.explanation]));
    expect(explanationByQuestion.size).toBe(60);

    for (const question of rows.questionRows) {
      expect(question.points).toBeGreaterThan(0);
      expect(explanationByQuestion.get(question.id)?.length ?? 0).toBeGreaterThan(15);
      const options = optionsByQuestion.get(question.id) ?? [];
      const correct = options.filter((option) => option.is_correct === 1);
      const payload = JSON.parse(question.payload_json) as Record<string, unknown>;
      const keys = new Set<string>();
      collectKeys(payload, keys);
      for (const key of FORBIDDEN_PAYLOAD_KEYS) expect(keys.has(key)).toBe(false);

      switch (question.type) {
        case 'single':
          expect(options.length).toBeGreaterThanOrEqual(3);
          expect(options.length).toBeLessThanOrEqual(4);
          expect(correct).toHaveLength(1);
          break;
        case 'multiple':
          expect(options).toHaveLength(4);
          expect(correct.length).toBeGreaterThanOrEqual(2);
          break;
        case 'boolean':
          expect(options).toHaveLength(2);
          expect(correct).toHaveLength(1);
          expect(options.map((option) => option.label).sort()).toEqual(['Doğru', 'Yanlış']);
          break;
        case 'fill':
          expect(correct.length).toBeGreaterThanOrEqual(1);
          expect(correct).toHaveLength(options.length);
          expect(payload.normalizationPolicyVersion).toBe('tr-nfc-v1');
          expect(typeof payload.caseSensitive).toBe('boolean');
          expect(typeof payload.placeholder).toBe('string');
          expect(typeof payload.maxLength).toBe('number');
          break;
        case 'ordering':
          expect(options.length).toBeGreaterThanOrEqual(3);
          expect(correct).toHaveLength(options.length);
          expect(options.map((option) => option.match_key)).toEqual(options.map((_, index) => String(index + 1)));
          break;
        case 'matching': {
          expect(options.length).toBeGreaterThanOrEqual(3);
          expect(correct).toHaveLength(options.length);
          const matchOptions = payload.matchOptions;
          expect(Array.isArray(matchOptions)).toBe(true);
          for (const option of options) {
            expect(option.match_key).not.toBeNull();
            expect((matchOptions as unknown[]).includes(option.match_key)).toBe(true);
          }
          break;
        }
        case 'image': {
          expect(options).toHaveLength(1);
          expect(correct).toHaveLength(1);
          expect(correct[0]!.match_key).not.toBeNull();
          expect(String(payload.imageUrl).startsWith('lesson-media/')).toBe(true);
          expect(String(payload.imageAlt).length).toBeGreaterThanOrEqual(10);
          const regions = payload.regions as { regionId: string }[];
          expect(Array.isArray(regions)).toBe(true);
          expect(regions.length).toBeGreaterThanOrEqual(2);
          expect(regions.map((region) => region.regionId)).toContain(correct[0]!.match_key);
          expect(payload.selectionMode).toBe('region');
          break;
        }
        default:
          throw new Error(`Unexpected question type ${question.type}`);
      }
    }
    await authority.close();
  });

  it('keeps quiz attempts idempotent per operation, version-locked, enrollment-gated, and durable', async () => {
    const authority = await openAuthority();
    await createStudent(authority, 'quiz-student');
    await createStudent(authority, 'quiz-student-2');
    const quiz = await authority.read((db) => db.get<{ id: string; course_id: string; quiz_version: number }>(
      `SELECT q.id, q.course_id, q.quiz_version FROM local_quizzes q JOIN local_courses c ON c.id = q.course_id
       WHERE c.published = 1 ORDER BY q.id LIMIT 1`,
    ));
    expect(quiz).not.toBeNull();
    const failed = { earnedPoints: 20, totalPoints: 40, percent: 50, passed: false, review: [{ questionId: 'q1', correct: false }] };
    const passed = { earnedPoints: 40, totalPoints: 40, percent: 100, passed: true, review: [{ questionId: 'q1', correct: true }] };
    const submit = (profileId: string, operationId: string, answers: string, result: typeof failed, version = quiz!.quiz_version) =>
      authority.transaction((tx) => authority.submitQuizAttemptWithin(tx, profileId, quiz!.id, version, operationId, answers, result));

    await expect(submit('quiz-student', 'attempt-1', '[]', failed)).rejects.toThrow(/enrollment/);
    await authority.enrollInCourse('quiz-student', quiz!.course_id, 'enroll-quiz-op');
    await authority.enrollInCourse('quiz-student-2', quiz!.course_id, 'enroll-quiz-op-2');
    await expect(submit('quiz-student', 'attempt-1', '[]', failed, quiz!.quiz_version + 1)).rejects.toThrow(/version/);
    expect(await authority.read((db) => db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_quiz_attempts'))).toEqual({ count: 0 });

    const firstReceipt = await submit('quiz-student', 'attempt-1', '[]', failed);
    expect(firstReceipt.attemptId).toBe('attempt-1');
    expect(firstReceipt.result).toEqual(failed);
    expect(await submit('quiz-student', 'attempt-1', '[]', passed)).toEqual(firstReceipt);
    await expect(submit('quiz-student', 'attempt-1', '[1]', failed)).rejects.toThrow(/different request/);

    const passReceipt = await submit('quiz-student', 'attempt-2', '[{"questionId":"q1"}]', passed);
    expect(passReceipt.result.passed).toBe(true);
    await submit('quiz-student-2', 'attempt-1', '[]', failed);

    const stored = await authority.read((db) => db.all<{
      profile_id: string; operation_id: string; quiz_id: string; quiz_version: number; answers_json: string; result_json: string; submitted_at: string;
    }>('SELECT * FROM local_quiz_attempts ORDER BY profile_id, operation_id'));
    expect(stored).toHaveLength(3);
    expect(stored.filter((row) => row.profile_id === 'quiz-student')).toHaveLength(2);
    expect(stored.find((row) => row.operation_id === 'attempt-2')?.result_json).toContain('"passed":true');
    expect(stored.find((row) => row.operation_id === 'attempt-2')?.answers_json).toBe('[{"questionId":"q1"}]');
    for (const row of stored) {
      expect(row.quiz_id).toBe(quiz!.id);
      expect(row.quiz_version).toBe(quiz!.quiz_version);
      expect(Number.isNaN(Date.parse(row.submitted_at))).toBe(false);
    }
    await authority.close();

    const reopened = await openAuthority();
    const afterReopen = await reopened.read((db) => db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_quiz_attempts'));
    expect(afterReopen?.count).toBe(3);
    const replay = await reopened.transaction((tx) => reopened.submitQuizAttemptWithin(
      tx, 'quiz-student', quiz!.id, quiz!.quiz_version, 'attempt-1', '[]', passed,
    ));
    expect(replay).toEqual(firstReceipt);
    await expect(reopened.transaction((tx) => reopened.submitQuizAttemptWithin(
      tx, 'quiz-student', quiz!.id, quiz!.quiz_version, 'attempt-1', '[9]', failed,
    ))).rejects.toThrow(/different request/);
    await reopened.close();
  });
});