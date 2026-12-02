import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';
import { openLocalAuthority } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { AUTHORITY_MIGRATIONS, migrateAuthority } from '@/storage/authority/migrations';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { loadValidatedAuthorityManifests } from '@/storage/authority/seed';

describe('local SQLite authority', () => {
  let directory: string;
  let file: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-authority-'));
    file = path.join(directory, 'beun_academy_local.db');
  });

  afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

  async function createStudent(authority: Awaited<ReturnType<typeof openLocalAuthority>>, id: string): Promise<void> {
    await authority.transaction(async (tx) => {
      await tx.run('INSERT INTO local_accounts (id, normalized_email, created_at) VALUES (?, ?, ?)', [id, `${id}@example.test`, '2026-01-01T00:00:00.000Z']);
      await tx.run('INSERT INTO local_profiles (id, display_name, created_at) VALUES (?, ?, ?)', [id, 'Student', '2026-01-01T00:00:00.000Z']);
      await tx.run('INSERT INTO local_roles (profile_id, role) VALUES (?, ?)', [id, 'student']);
    });
  }

  it('persists quiz attempts atomically, rejects conflicting replay, and retains them on reopen', async () => {
    const authority = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    await createStudent(authority, 'quiz-student');
    const quiz = await authority.read((db) => db.get<{ id: string; course_id: string; quiz_version: number }>(
      'SELECT id, course_id, quiz_version FROM local_quizzes LIMIT 1',
    ));
    expect(quiz).not.toBeNull();
    const submit = (answers: string, version = quiz!.quiz_version) => authority.transaction((tx) =>
      authority.submitQuizAttemptWithin(tx, 'quiz-student', quiz!.id, version, 'quiz-operation', answers,
        { earnedPoints: 1, totalPoints: 2, percent: 50, passed: false, review: [] }));
    await expect(submit('[]')).rejects.toThrow('enrollment');
    await authority.enrollInCourse('quiz-student', quiz!.course_id, 'enroll-quiz');
    await expect(submit('[]', quiz!.quiz_version + 1)).rejects.toThrow('version');
    const receipt = await submit('[]');
    expect(await submit('[]')).toEqual(receipt);
    await expect(submit('[1]')).rejects.toThrow('different request');
    await expect(authority.transaction(async (tx) => {
      await authority.submitQuizAttemptWithin(tx, 'quiz-student', quiz!.id, quiz!.quiz_version,
        'rollback-quiz', '[]', { earnedPoints: 1, totalPoints: 2, percent: 50, passed: false, review: [] });
      throw new Error('abort quiz');
    })).rejects.toThrow('abort quiz');
    await authority.close();
    const reopened = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    const count = await reopened.read((db) => db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_quiz_attempts'));
    expect(count?.count).toBe(1);
    const replay = await reopened.transaction((tx) => reopened.submitQuizAttemptWithin(tx, 'quiz-student', quiz!.id,
      quiz!.quiz_version, 'quiz-operation', '[]', { earnedPoints: 0, totalPoints: 2, percent: 0, passed: false, review: [] }));
    expect(replay).toEqual(receipt);
    await reopened.close();
  });

  it('migrates a real SQLite file, seeds validated content idempotently, and reopens durable enrollment and progress', async () => {
    const authority = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    const seed = await authority.seedContent();
    expect(seed).toEqual({ categories: 5, courses: 5, modules: 15, lessons: 30, quizzes: 15, questions: expect.any(Number) });
    await authority.seedContent();

    await createStudent(authority, 'student-1');

    await authority.enrollInCourse('student-1', 'course-beun-python-101', 'enroll-op-1');
    await expect(authority.enrollInCourse('student-1', 'course-beun-python-101', 'enroll-op-1')).resolves.toEqual({ enrolled: true });
    const started = await authority.saveLessonProgress('student-1', 'lesson-beun-python-m1-l1', 'progress-op-1', 40, false, 0);
    const beforeCompletion = await authority.read(async (db) => ({
      enrollment: await db.get<{ id: string; status: string; completed_at: string | null }>(
        'SELECT id, status, completed_at FROM local_enrollments WHERE profile_id = ? AND course_id = ?',
        ['student-1', 'course-beun-python-101'],
      ),
      course: await db.get<{ created_at: string | null; updated_at: string | null }>(
        'SELECT created_at, updated_at FROM local_courses WHERE id = ?', ['course-beun-python-101'],
      ),
      progress: await db.get<{ started_at: string | null; completed_at: string | null }>(
        'SELECT started_at, completed_at FROM local_lesson_progress WHERE profile_id = ? AND lesson_id = ?',
        ['student-1', 'lesson-beun-python-m1-l1'],
      ),
    }));
    expect(beforeCompletion.enrollment).toEqual({
      id: 'local-enrollment:student-1:course-beun-python-101', status: 'active', completed_at: null,
    });
    expect(Date.parse(beforeCompletion.course?.created_at ?? '')).not.toBeNaN();
    expect(beforeCompletion.course?.updated_at).toBe(beforeCompletion.course?.created_at);
    expect(Date.parse(beforeCompletion.progress?.started_at ?? '')).not.toBeNaN();
    expect(beforeCompletion.progress?.completed_at).toBeNull();
    const completed = await authority.saveLessonProgress('student-1', 'lesson-beun-python-m1-l1', 'progress-op-2', 100, true, started.revision);
    const completionTime = await authority.read((db) => db.get<{ completed_at: string | null }>(
      'SELECT completed_at FROM local_lesson_progress WHERE profile_id = ? AND lesson_id = ?',
      ['student-1', 'lesson-beun-python-m1-l1'],
    ));
    expect(Date.parse(completionTime?.completed_at ?? '')).not.toBeNaN();
    await expect(authority.saveLessonProgress('student-1', 'lesson-beun-python-m1-l1', 'progress-op-2', 100, true, started.revision)).resolves.toEqual(completed);
    await authority.close();

    const reopened = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    const state = await reopened.read(async (db) => ({
      enrollments: await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_enrollments WHERE profile_id = ?', ['student-1']),
      progress: await db.get<{ completed_percent: number; completed: number; started_at: string | null; completed_at: string | null }>('SELECT completed_percent, completed, started_at, completed_at FROM local_lesson_progress WHERE profile_id = ? AND lesson_id = ?', ['student-1', 'lesson-beun-python-m1-l1']),
      foreignKeys: await db.all<{ table: string; from: string; to: string }>('PRAGMA foreign_key_list(local_lesson_progress)'),
      violations: await db.all('PRAGMA foreign_key_check'),
      questionColumns: await db.all<{ name: string }>('PRAGMA table_info(local_questions)'),
      privateAnswerCount: await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_private_answers'),
    }));
    expect(state.enrollments?.count).toBe(1);
    expect(state.progress?.completed_percent).toBe(100);
    expect(state.progress?.completed).toBe(1);
    expect(state.progress?.started_at).not.toBeNull();
    expect(state.progress?.completed_at).not.toBeNull();
    expect(state.foreignKeys.length).toBeGreaterThan(0);
    expect(state.violations).toEqual([]);
    expect(state.questionColumns.some((column) => column.name === 'explanation')).toBe(false);
    expect(state.privateAnswerCount?.count).toBeGreaterThan(0);
    await reopened.close();
  });

  it('rolls back a transaction and rejects operation id reuse with a different intent', async () => {
    const authority = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    await createStudent(authority, 'student-1');
    await expect(authority.transaction(async (tx) => {
      await tx.run('INSERT INTO local_accounts (id, normalized_email, created_at) VALUES (?, ?, ?)', ['rollback', 'r@example.test', '2026-01-01T00:00:00.000Z']);
      throw new Error('rollback me');
    })).rejects.toThrow('rollback me');
    await expect(authority.enrollInCourse('student-1', 'course-beun-python-101', 'reused-op')).resolves.toBeDefined();
    await expect(authority.enrollInCourse('student-1', 'course-beun-web-101', 'reused-op')).rejects.toThrow();
    const row = await authority.read((db) => db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_accounts WHERE id = ?', ['rollback']));
    expect(row?.count).toBe(0);
    await authority.close();
  });

  it('replays the original operation response for no-op enrollments and earlier progress writes', async () => {
    const authority = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    await createStudent(authority, 'student-a');
    await createStudent(authority, 'student-b');
    await authority.enrollInCourse('student-a', 'course-beun-python-101', 'enroll-a');
    await authority.enrollInCourse('student-b', 'course-beun-python-101', 'enroll-a');
    await authority.enrollInCourse('student-a', 'course-beun-python-101', 'enroll-a-noop');
    await expect(authority.enrollInCourse('student-a', 'course-beun-python-101', 'enroll-a-noop')).resolves.toEqual({ enrolled: false });

    const first = await authority.saveLessonProgress('student-a', 'lesson-beun-python-m1-l1', 'progress-a1', 40, false, 0);
    const second = await authority.saveLessonProgress('student-a', 'lesson-beun-python-m1-l1', 'progress-a2', 75, false, first.revision);
    await expect(authority.saveLessonProgress('student-a', 'lesson-beun-python-m1-l1', 'progress-a1', 40, false, 0)).resolves.toEqual(first);
    expect(second.revision).toBe(2);
    await expect(authority.saveLessonProgress('student-a', 'lesson-beun-python-m1-l1', 'stale-write', 30, false, first.revision)).rejects.toThrow('revision conflict');
    await expect(authority.saveLessonProgress('student-a', 'lesson-beun-python-m1-l1', 'invalid-complete', 90, true)).rejects.toThrow('must be 100 percent');
    const third = await authority.saveLessonProgress('student-a', 'lesson-beun-python-m1-l1', 'progress-a3', 20, false, second.revision);
    expect(third.revision).toBe(3);
    const saved = await authority.read((db) => db.get<{ completed_percent: number; completed: number }>(
      'SELECT completed_percent, completed FROM local_lesson_progress WHERE profile_id = ? AND lesson_id = ?',
      ['student-a', 'lesson-beun-python-m1-l1'],
    ));
    expect(saved).toEqual({ completed_percent: 75, completed: 0 });
    const completed = await authority.saveLessonProgress('student-a', 'lesson-beun-python-m1-l1', 'progress-a4', 100, true, third.revision);
    expect(completed.revision).toBe(4);
    await expect(authority.saveLessonProgress('student-a', 'lesson-beun-python-m1-l1', 'progress-a4', 100, true, third.revision)).resolves.toEqual(completed);
    await authority.close();
  });

  it('upgrades accepted v1 rows without inventing historical timestamps', async () => {
    const manifests = loadValidatedAuthorityManifests();
    const manifest = manifests[0]!;
    const module = manifest.modules[0]!;
    const lesson = module.lessons[0]!;
    const driver = await NodeSqliteDriver.open(file);
    await driver.exec(`CREATE TABLE local_schema_migrations (
      version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL
    )`);
    const v1 = AUTHORITY_MIGRATIONS[0]!;
    await driver.withTransaction(async (tx) => {
      await v1.up(tx);
      await tx.run('INSERT INTO local_schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
        [v1.version, v1.name, v1.checksum, '2026-01-01T00:00:00.000Z']);
    });
    await driver.run('INSERT INTO local_accounts (id, normalized_email, created_at) VALUES (?, ?, ?)',
      ['legacy-student', 'legacy@example.test', '2026-01-01T00:00:00.000Z']);
    await driver.run('INSERT INTO local_profiles (id, display_name, created_at) VALUES (?, ?, ?)',
      ['legacy-student', 'Legacy Student', '2026-01-01T00:00:00.000Z']);
    const { category, course } = manifest;
    await driver.run('INSERT INTO local_categories (id, slug, name, description, accent, artwork_key, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [category.id, category.slug, category.name, category.description, category.accent, category.artworkKey, category.position]);
    await driver.run(`INSERT INTO local_courses (id, category_id, slug, title, subtitle, description, cover_key, difficulty, language, estimated_minutes, outcomes_json, prerequisites_json, skills_json, target_audience, instructor_name, instructor_title, published, content_version)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [course.id, category.id, course.slug, course.title, course.subtitle, course.description, course.coverKey, course.difficulty, course.language, 10, JSON.stringify(course.outcomes), JSON.stringify(course.prerequisites), JSON.stringify(course.skills), course.targetAudience, course.instructorName, course.instructorTitle, 1, course.contentVersion]);
    await driver.run('INSERT INTO local_modules (id, course_id, name, description, position) VALUES (?, ?, ?, ?, ?)',
      [module.id, course.id, module.name, module.description, module.position]);
    await driver.run('INSERT INTO local_lessons (id, module_id, title, type, estimated_minutes, objective, completion_rule, preview, position, xp_reward) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [lesson.id, module.id, lesson.title, lesson.type, lesson.estimatedMinutes, lesson.objective, lesson.completionRule, Number(lesson.preview), lesson.position, lesson.xpReward]);
    await driver.run('INSERT INTO local_enrollments (profile_id, course_id, enrolled_at, status) VALUES (?, ?, ?, ?)',
      ['legacy-student', course.id, '2025-06-01T10:00:00.000Z', 'active']);
    await driver.run(`INSERT INTO local_lesson_progress (profile_id, course_id, lesson_id, completed_percent, completed, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`, ['legacy-student', course.id, lesson.id, 55, 0, '2025-07-01T10:00:00.000Z']);
    await driver.close();

    const upgraded = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    const migrated = await upgraded.read(async (db) => ({
      enrollment: await db.get<{ id: string; enrolled_at: string; status: string; completed_at: string | null }>(
        'SELECT id, enrolled_at, status, completed_at FROM local_enrollments WHERE profile_id = ?', ['legacy-student'],
      ),
      progress: await db.get<{ completed_percent: number; started_at: string | null; completed_at: string | null }>(
        'SELECT completed_percent, started_at, completed_at FROM local_lesson_progress WHERE profile_id = ? AND lesson_id = ?',
        ['legacy-student', lesson.id],
      ),
      historicalCourse: await db.get<{ created_at: string | null; updated_at: string | null }>(
        'SELECT created_at, updated_at FROM local_courses WHERE id = ?', [course.id],
      ),
      newlySeededCourse: await db.get<{ created_at: string | null; updated_at: string | null }>(
        'SELECT created_at, updated_at FROM local_courses WHERE id = ?', ['course-beun-web-101'],
      ),
      versions: await db.all<{ version: number }>('SELECT version FROM local_schema_migrations ORDER BY version'),
    }));
    expect(migrated.enrollment).toEqual({
      id: `local-enrollment:legacy-student:${course.id}`,
      enrolled_at: '2025-06-01T10:00:00.000Z', status: 'active', completed_at: null,
    });
    expect(migrated.progress).toEqual({ completed_percent: 55, started_at: null, completed_at: null });
    expect(migrated.historicalCourse).toEqual({ created_at: null, updated_at: null });
    expect(Date.parse(migrated.newlySeededCourse?.created_at ?? '')).not.toBeNaN();
    expect(migrated.newlySeededCourse?.updated_at).toBe(migrated.newlySeededCourse?.created_at);
    expect(migrated.versions).toEqual(AUTHORITY_MIGRATIONS.map(({ version }) => ({ version })));
    await upgraded.close();
  });

  it('does not allow manual completion of quiz-required lessons', async () => {
    const authority = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    await createStudent(authority, 'quiz-student');
    const manifest = loadValidatedAuthorityManifests().find((item) => item.modules.some((entry) => entry.lessons.some((itemLesson) => itemLesson.quiz)));
    const quizLesson = manifest?.modules.flatMap((item) => item.lessons).find((item) => item.quiz);
    expect(quizLesson).toBeDefined();
    await authority.enrollInCourse('quiz-student', manifest!.course.id, 'quiz-enrollment');
    await expect(authority.saveLessonProgress('quiz-student', quizLesson!.id, 'manual-complete', 100, true)).rejects.toThrow('verified quiz receipt');
    const progress = await authority.read((db) => db.get('SELECT * FROM local_lesson_progress WHERE profile_id = ?', ['quiz-student']));
    expect(progress).toBeNull();
    await authority.close();
  });

  it('closes admission immediately, drains admitted work, and deduplicates close calls', async () => {
    const authority = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    let release!: () => void;
    let started!: () => void;
    const startedPromise = new Promise<void>((resolve) => { started = resolve; });
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const inFlight = authority.read(async () => {
      started();
      await blocked;
      return 'drained';
    });
    await startedPromise;
    const closeA = authority.close();
    const closeB = authority.close();
    expect(closeA).toBe(closeB);
    await expect(authority.read(async () => 'late')).rejects.toThrow('closing or closed');
    release();
    await expect(inFlight).resolves.toBe('drained');
    await closeA;
    await expect(authority.read(async () => 'after close')).rejects.toThrow('closing or closed');
  });

  it('supports session authorization and protected writes in one queued transaction', async () => {
    const authority = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    const auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
    const grant = await auth.register({
      email: 'session@example.test', password: 'Session Protected Write!9', displayName: 'Session Student', acceptTerms: true,
    });
    let release!: () => void;
    let started!: () => void;
    const startedPromise = new Promise<void>((resolve) => { started = resolve; });
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const protectedWrite = authority.transaction(async (tx) => {
      const principal = await auth.resolveSessionWithin(tx, grant.sessionToken);
      if (!principal) throw new Error('Active session required');
      started();
      await blocked;
      const enrollment = await authority.enrollInCourseWithin(tx, principal.profile.id, 'course-beun-python-101', 'session-enroll');
      const progress = await authority.saveLessonProgressWithin(
        tx, principal.profile.id, 'lesson-beun-python-m1-l1', 'session-progress', 25, false, 0,
      );
      return { enrollment, progress };
    });
    await startedPromise;
    const revoke = auth.revokeSession(grant.sessionToken);
    release();
    await expect(protectedWrite).resolves.toEqual({ enrollment: { enrolled: true }, progress: { revision: 1 } });
    await revoke;

    await expect(authority.transaction(async (tx) => {
      const principal = await auth.resolveSessionWithin(tx, grant.sessionToken);
      if (!principal) throw new Error('Active session required');
      return authority.enrollInCourseWithin(tx, principal.profile.id, 'course-beun-web-101', 'revoked-enroll');
    })).rejects.toThrow('Active session required');
    const enrollmentCount = await authority.read((db) => db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM local_enrollments WHERE profile_id = ?', [grant.profile.id],
    ));
    expect(enrollmentCount?.count).toBe(1);
    await authority.close();
  });

  it('rejects conflicting seed slugs atomically instead of skipping rows', async () => {
    const driver = await NodeSqliteDriver.open(file);
    await migrateAuthority(driver);
    const category = loadValidatedAuthorityManifests()[0]!.category;
    await driver.run(
      `INSERT INTO local_categories (id, slug, name, description, accent, artwork_key, position)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['other-category', category.slug, 'Existing local edit', 'Existing local category entry', category.accent, category.artworkKey, category.position],
    );
    await driver.close();

    await expect(openLocalAuthority(file, { openDriver: NodeSqliteDriver.open })).rejects.toThrow('identity collision');
    const inspect = await NodeSqliteDriver.open(file);
    const counts = await inspect.get<{ categories: number; courses: number; modules: number }>(
      `SELECT (SELECT COUNT(*) FROM local_categories) AS categories,
              (SELECT COUNT(*) FROM local_courses) AS courses,
              (SELECT COUNT(*) FROM local_modules) AS modules`,
    );
    expect(counts).toEqual({ categories: 1, courses: 0, modules: 0 });
    const retained = await inspect.get<{ id: string; name: string }>('SELECT id, name FROM local_categories');
    expect(retained).toEqual({ id: 'other-category', name: 'Existing local edit' });
    await inspect.close();
  });

  it('rejects module parent and sequence collisions while rolling back seed inserts', async () => {
    const manifests = loadValidatedAuthorityManifests();
    const first = manifests[0]!;
    const other = manifests[1]!;
    const driver = await NodeSqliteDriver.open(file);
    await migrateAuthority(driver);
    for (const manifest of [first, other]) {
      const { category, course } = manifest;
      await driver.run('INSERT INTO local_categories (id, slug, name, description, accent, artwork_key, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [category.id, category.slug, category.name, category.description, category.accent, category.artworkKey, category.position]);
      await driver.run(`INSERT INTO local_courses (id, category_id, slug, title, subtitle, description, cover_key, difficulty, language, estimated_minutes, outcomes_json, prerequisites_json, skills_json, target_audience, instructor_name, instructor_title, published, content_version)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [course.id, category.id, course.slug, course.title, course.subtitle, course.description, course.coverKey, course.difficulty, course.language, 10, '[]', '[]', '[]', course.targetAudience, course.instructorName, course.instructorTitle, 1, course.contentVersion]);
    }
    const firstModule = first.modules[0]!;
    await driver.run('INSERT INTO local_modules (id, course_id, name, description, position) VALUES (?, ?, ?, ?, ?)',
      [firstModule.id, other.course.id, firstModule.name, firstModule.description, firstModule.position]);
    await driver.close();

    await expect(openLocalAuthority(file, { openDriver: NodeSqliteDriver.open })).rejects.toThrow('identity collision');
    const inspect = await NodeSqliteDriver.open(file);
    const counts = await inspect.get<{ modules: number; lessons: number }>(
      'SELECT (SELECT COUNT(*) FROM local_modules) AS modules, (SELECT COUNT(*) FROM local_lessons) AS lessons',
    );
    expect(counts).toEqual({ modules: 1, lessons: 0 });
    const retained = await inspect.get<{ course_id: string }>('SELECT course_id FROM local_modules WHERE id = ?', [firstModule.id]);
    expect(retained?.course_id).toBe(other.course.id);
    await inspect.close();

    const sequenceFile = path.join(directory, 'sequence.db');
    const sequenceDb = await NodeSqliteDriver.open(sequenceFile);
    await migrateAuthority(sequenceDb);
    const { category, course } = first;
    await sequenceDb.run('INSERT INTO local_categories (id, slug, name, description, accent, artwork_key, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [category.id, category.slug, category.name, category.description, category.accent, category.artworkKey, category.position]);
    await sequenceDb.run(`INSERT INTO local_courses (id, category_id, slug, title, subtitle, description, cover_key, difficulty, language, estimated_minutes, outcomes_json, prerequisites_json, skills_json, target_audience, instructor_name, instructor_title, published, content_version)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [course.id, category.id, course.slug, course.title, course.subtitle, course.description, course.coverKey, course.difficulty, course.language, 10, '[]', '[]', '[]', course.targetAudience, course.instructorName, course.instructorTitle, 1, course.contentVersion]);
    await sequenceDb.run('INSERT INTO local_modules (id, course_id, name, description, position) VALUES (?, ?, ?, ?, ?)',
      ['different-module-id', course.id, 'Existing module', 'Existing local ordering', 2]);
    await sequenceDb.close();
    await expect(openLocalAuthority(sequenceFile, { openDriver: NodeSqliteDriver.open })).rejects.toThrow('identity collision');
    const inspectSequence = await NodeSqliteDriver.open(sequenceFile);
    const sequenceCounts = await inspectSequence.get<{ modules: number }>('SELECT COUNT(*) AS modules FROM local_modules');
    expect(sequenceCounts?.modules).toBe(1);
    await inspectSequence.close();
  });

  it('rejects migration gaps, altered checksums, and invalid foreign keys on reopen', async () => {
    expect(AUTHORITY_MIGRATIONS[0]?.checksum).toBe('fnv1a32:506d0bbb');
    for (const [name, tamper, message] of [
      ['gap', async (db: NodeSqliteDriver) => db.run('DELETE FROM local_schema_migrations WHERE version = 1'), 'contiguous sequence'],
      ['checksum', async (db: NodeSqliteDriver) => db.run("UPDATE local_schema_migrations SET checksum = 'tampered' WHERE version = 1"), 'metadata does not match'],
      ['foreign-key', async (db: NodeSqliteDriver) => {
        await db.exec('PRAGMA foreign_keys = OFF');
        await db.run("INSERT INTO local_enrollments (profile_id, course_id, enrolled_at) VALUES ('missing-profile', 'missing-course', '2026-01-01T00:00:00.000Z')");
      }, 'foreign key violation'],
    ] as const) {
      const target = path.join(directory, `${name}.db`);
      const authority = await openLocalAuthority(target, { openDriver: NodeSqliteDriver.open });
      await authority.close();
      const raw = await NodeSqliteDriver.open(target);
      await tamper(raw);
      await raw.close();
      await expect(openLocalAuthority(target, { openDriver: NodeSqliteDriver.open })).rejects.toThrow(message);
    }
  });
});
