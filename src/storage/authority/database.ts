import { ExpoSqliteDriver, type SqliteDriver, type SqliteExecutor } from '../sqlite/driver';
import { migrateAuthority } from './migrations';
import { seedAuthorityContent, type AuthoritySeedCounts } from './seed';

export const LOCAL_AUTHORITY_DATABASE_NAME = 'beun_academy_local.db';

export interface OpenLocalAuthorityOptions {
  readonly openDriver?: (filePath: string) => Promise<SqliteDriver>;
}

export interface LocalQuizResult {
  readonly earnedPoints: number;
  readonly totalPoints: number;
  readonly percent: number;
  readonly passed: boolean;
  readonly review: readonly unknown[];
}

export class LocalAuthorityDatabase {
  private tail: Promise<void> = Promise.resolve();
  private closing = false;
  private closePromise: Promise<void> | null = null;

  private constructor(private readonly driver: SqliteDriver) {}

  static async open(filePath = LOCAL_AUTHORITY_DATABASE_NAME, options: OpenLocalAuthorityOptions = {}): Promise<LocalAuthorityDatabase> {
    const driver = await (options.openDriver ?? ((name) => ExpoSqliteDriver.open(name)))(filePath);
    try {
      await migrateAuthority(driver);
      const authority = new LocalAuthorityDatabase(driver);
      await authority.transaction((tx) => seedAuthorityContent(tx));
      return authority;
    } catch (error) {
      await driver.close();
      throw error;
    }
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    if (this.closing) return Promise.reject(new Error('Local authority database is closing or closed'));
    const result = this.tail.then(operation);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  /**
   * Runs a serialized read. The callback is a non-reentrant executor scope:
   * use only `db` and do not call/await another authority method inside it.
   */
  read<T>(query: (db: SqliteExecutor) => Promise<T>): Promise<T> {
    return this.enqueue(() => query(this.driver));
  }

  /** Transaction callbacks are non-reentrant; perform all work through `tx`. */
  transaction<T>(work: (tx: SqliteExecutor) => Promise<T>): Promise<T> {
    return this.enqueue(() => this.driver.withTransaction(work));
  }

  seedContent(): Promise<AuthoritySeedCounts> {
    return this.transaction((tx) => seedAuthorityContent(tx));
  }

  /** Caller computes result from private answers within this same transaction. */
  async submitQuizAttemptWithin(tx: SqliteExecutor, profileId: string, quizId: string, quizVersion: number,
    operationId: string, canonicalAnswers: string, result: LocalQuizResult,
    mode: 'graded' | 'practice' = 'graded'): Promise<{
      attemptId: string; quizId: string; quizVersion: number; result: LocalQuizResult; submittedAt: string;
    }> {
    if (!profileId.trim() || !quizId.trim() || !operationId.trim() || !Number.isInteger(quizVersion) || quizVersion < 1) {
      throw new Error('Invalid quiz attempt identity or version');
    }
    const request = JSON.stringify({ kind: 'quiz_submit', quizId, quizVersion, canonicalAnswers, mode });
    const replay = await this.replayOperation(tx, profileId, operationId, request);
    if (replay) return replay as { attemptId: string; quizId: string; quizVersion: number; result: LocalQuizResult; submittedAt: string };
    const quiz = await tx.get<{ quiz_version: number; course_id: string }>(
      `SELECT q.quiz_version, q.course_id FROM local_quizzes q JOIN local_courses c ON c.id = q.course_id
       WHERE q.id = ? AND c.published = 1`, [quizId]);
    if (!quiz) throw new Error('Published quiz does not exist');
    if (quiz.quiz_version !== quizVersion) throw new Error('Quiz version conflict');
    const enrollment = await tx.get(
      mode === 'practice'
        ? "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')"
        : "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status = 'active'",
      [profileId, quiz.course_id]);
    if (!enrollment) throw new Error(mode === 'practice' ? 'Course enrollment required' : 'Active enrollment required');
    const submittedAt = new Date().toISOString();
    const receipt = { attemptId: operationId, quizId, quizVersion, result, submittedAt };
    await tx.run(`INSERT INTO local_quiz_attempts
      (profile_id, operation_id, quiz_id, quiz_version, answers_json, result_json, submitted_at, mode)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [profileId, operationId, quizId, quizVersion, canonicalAnswers, JSON.stringify(result), submittedAt, mode]);
    await this.recordOperation(tx, profileId, operationId, 'quiz_submit', request, receipt, quizId, submittedAt);
    return receipt;
  }

  enrollInCourse(profileId: string, courseId: string, operationId: string): Promise<{ enrolled: boolean }> {
    return this.transaction((tx) => this.enrollInCourseWithin(tx, profileId, courseId, operationId));
  }

  /**
   * Runs inside an existing authority transaction. Protected transports may resolve
   * a session through this same executor, then pass only its derived profile ID.
   * The caller owns the transaction; this method never enters the public queue.
   */
  async enrollInCourseWithin(
    tx: SqliteExecutor,
    profileId: string,
    courseId: string,
    operationId: string,
  ): Promise<{ enrolled: boolean }> {
    if (!profileId.trim() || !courseId.trim() || !operationId.trim()) return Promise.reject(new Error('Profile, course, and operation IDs are required'));
    if (profileId.includes(':') || courseId.includes(':')) return Promise.reject(new Error('Profile and course IDs must not contain colons'));
    const request = JSON.stringify({ kind: 'enroll_course', courseId });
    const replay = await this.replayOperation(tx, profileId, operationId, request);
    if (replay) return replay as { enrolled: boolean };
    const profile = await tx.get('SELECT id FROM local_profiles WHERE id = ?', [profileId]);
    if (!profile) throw new Error('Local profile does not exist');
    const course = await tx.get('SELECT id FROM local_courses WHERE id = ? AND published = 1', [courseId]);
    if (!course) throw new Error('Published local course does not exist');
    const now = new Date().toISOString();
    const result = await tx.run(
      `INSERT OR IGNORE INTO local_enrollments (id, profile_id, course_id, enrolled_at, status)
       VALUES (?, ?, ?, ?, 'active')`,
      [`local-enrollment:${profileId}:${courseId}`, profileId, courseId, now],
    );
    const response = { enrolled: result.changes > 0 };
    await this.recordOperation(tx, profileId, operationId, 'enroll_course', request, response, courseId, now);
    return response;
  }

  saveLessonProgress(
    profileId: string,
    lessonId: string,
    operationId: string,
    completedPercent: number,
    completed: boolean,
    expectedRevision?: number,
  ): Promise<{ revision: number }> {
    return this.transaction((tx) => this.saveLessonProgressWithin(
      tx, profileId, lessonId, operationId, completedPercent, completed, expectedRevision,
    ));
  }

  /** Same-transaction variant for session-authorized transports; never re-enters the queue. */
  async saveLessonProgressWithin(
    tx: SqliteExecutor,
    profileId: string,
    lessonId: string,
    operationId: string,
    completedPercent: number,
    completed: boolean,
    expectedRevision?: number,
  ): Promise<{ revision: number }> {
    if (!profileId.trim() || !lessonId.trim() || !operationId.trim()) return Promise.reject(new Error('Profile, lesson, and operation IDs are required'));
    if (!Number.isInteger(completedPercent) || completedPercent < 0 || completedPercent > 100) return Promise.reject(new Error('Progress must be an integer from 0 to 100'));
    if (completed && completedPercent !== 100) return Promise.reject(new Error('Completed lesson progress must be 100 percent'));
    const request = JSON.stringify({ kind: 'save_lesson_progress', lessonId, completedPercent, completed, expectedRevision: expectedRevision ?? null });
    const replay = await this.replayOperation(tx, profileId, operationId, request);
    if (replay) return replay as { revision: number };
    const lesson = await tx.get<{ course_id: string; completion_rule: string }>(
      `SELECT m.course_id, l.completion_rule FROM local_lessons l JOIN local_modules m ON m.id = l.module_id WHERE l.id = ?`, [lessonId],
    );
    if (!lesson) throw new Error('Local lesson does not exist');
    if (completed && lesson.completion_rule === 'quiz_pass') {
      throw new Error('Quiz-required lesson completion needs a verified quiz receipt');
    }
    const enrollment = await tx.get(
      `SELECT 1 AS enrolled FROM local_enrollments
       WHERE profile_id = ? AND course_id = ? AND status = 'active'`, [profileId, lesson.course_id],
    );
    if (!enrollment) throw new Error('An active course enrollment is required to save lesson progress');
    const prior = await tx.get<{ revision: number; completed_percent: number; completed: number; started_at: string | null; completed_at: string | null }>(
      'SELECT revision, completed_percent, completed, started_at, completed_at FROM local_lesson_progress WHERE profile_id = ? AND lesson_id = ?', [profileId, lessonId],
    );
    if (expectedRevision !== undefined && (prior?.revision ?? 0) !== expectedRevision) {
      throw new Error('Lesson progress revision conflict');
    }
    const now = new Date().toISOString();
    const effectivePercent = Math.max(completed ? 100 : completedPercent, prior?.completed_percent ?? 0);
    const effectiveCompleted = completed || Boolean(prior?.completed);
    const startedAt = prior ? prior.started_at : now;
    const completedAt = completed && !prior?.completed ? now : null;
    await tx.run(
      `INSERT INTO local_lesson_progress
       (profile_id, course_id, lesson_id, completed_percent, completed, updated_at, started_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (profile_id, lesson_id) DO UPDATE SET
         completed_percent = MAX(local_lesson_progress.completed_percent, excluded.completed_percent),
         completed = MAX(local_lesson_progress.completed, excluded.completed),
         revision = local_lesson_progress.revision + 1,
         updated_at = excluded.updated_at,
         completed_at = CASE
           WHEN local_lesson_progress.completed = 0 AND excluded.completed = 1 THEN excluded.completed_at
           ELSE local_lesson_progress.completed_at
         END`,
      [profileId, lesson.course_id, lessonId, effectivePercent, Number(effectiveCompleted), now, startedAt, completedAt],
    );
    await this.recordOperation(tx, profileId, operationId, 'save_lesson_progress', request, { revision: (prior?.revision ?? 0) + 1 }, lessonId, now);
    if (effectiveCompleted) await syncCourseCompletion(tx, profileId, lesson.course_id, now);
    const saved = await tx.get<{ revision: number }>(
      'SELECT revision FROM local_lesson_progress WHERE profile_id = ? AND lesson_id = ?', [profileId, lessonId],
    );
    return { revision: saved?.revision ?? 1 };
  }

  private async replayOperation(tx: SqliteExecutor, profileId: string, operationId: string, request: string): Promise<unknown | null> {
    const operation = await tx.get<{ request_payload: string; response_json: string }>(
      'SELECT request_payload, response_json FROM local_operations WHERE profile_id = ? AND operation_id = ?', [profileId, operationId],
    );
    if (!operation) return null;
    if (operation.request_payload !== request) throw new Error('Operation ID was already used for a different request');
    return JSON.parse(operation.response_json) as unknown;
  }

  private async recordOperation(tx: SqliteExecutor, profileId: string, operationId: string, kind: string, request: string, response: unknown, entityId: string, now: string): Promise<void> {
    await tx.run(
      `INSERT INTO local_operations (profile_id, operation_id, kind, request_payload, response_json, entity_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`, [profileId, operationId, kind, request, JSON.stringify(response), entityId, now],
    );
  }

  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closing = true; // Close admission synchronously; already queued work remains in `tail`.
    const closePromise = this.tail.then(() => this.driver.close());
    this.closePromise = closePromise;
    this.tail = closePromise.then(() => undefined, () => undefined);
    return closePromise;
  }
}

/**
 * Marks an active enrollment completed once every published lesson has a completed
 * progress row. No published lessons means nothing to complete. Idempotent.
 */
export async function syncCourseCompletion(
  tx: SqliteExecutor,
  profileId: string,
  courseId: string,
  now: string,
): Promise<void> {
  const counts = await tx.get<{ total: number; remaining: number }>(
    `SELECT
       (SELECT COUNT(*) FROM local_lessons l JOIN local_modules m ON m.id = l.module_id
          JOIN local_courses c ON c.id = m.course_id
          WHERE m.course_id = ? AND c.published = 1) AS total,
       (SELECT COUNT(*) FROM local_lessons l JOIN local_modules m ON m.id = l.module_id
          JOIN local_courses c ON c.id = m.course_id
          WHERE m.course_id = ? AND c.published = 1
            AND NOT EXISTS (
              SELECT 1 FROM local_lesson_progress p
              WHERE p.profile_id = ? AND p.lesson_id = l.id AND p.completed = 1
            )) AS remaining`,
    [courseId, courseId, profileId],
  );
  if (Number(counts?.total ?? 0) === 0 || Number(counts?.remaining ?? 0) > 0) return;

  const policy = await tx.get<{ requires_projects: number; min_quiz_percent: number; requires_final: number }>(
    'SELECT requires_projects, min_quiz_percent, requires_final FROM local_courses WHERE id = ?', [courseId],
  );
  if (policy?.requires_projects === 1) {
    const projects = await tx.get<{ total: number; done: number }>(
      `SELECT
         (SELECT COUNT(*) FROM local_mini_projects p WHERE p.course_id = ? AND p.published = 1) AS total,
         (SELECT COUNT(*) FROM local_mini_project_progress pr
            JOIN local_mini_projects p2 ON p2.id = pr.project_id
            WHERE p2.course_id = ? AND p2.published = 1 AND pr.profile_id = ? AND pr.completed = 1) AS done`,
      [courseId, courseId, profileId],
    );
    if (Number(projects?.total ?? 0) > Number(projects?.done ?? 0)) return;
  }
  const minPercent = Number(policy?.min_quiz_percent ?? 0);
  if (minPercent > 0) {
    const quizzes = await tx.all<{ id: string }>('SELECT id FROM local_quizzes WHERE course_id = ?', [courseId]);
    for (const quiz of quizzes) {
      const latest = await tx.get<{ percent: number }>(
        `SELECT CAST(json_extract(result_json, '$.percent') AS INTEGER) AS percent
         FROM local_quiz_attempts
         WHERE profile_id = ? AND quiz_id = ? AND mode = 'graded'
         ORDER BY submitted_at DESC LIMIT 1`,
        [profileId, quiz.id],
      );
      if (latest && latest.percent < minPercent) return;
    }
  }
  if (policy?.requires_final === 1) {
    const final = await tx.get<{ id: string }>(
      'SELECT id FROM local_course_finals WHERE course_id = ? AND published = 1', [courseId],
    );
    if (!final) return;
    const passedFinal = await tx.get(
      `SELECT 1 AS passed FROM local_final_attempts
       WHERE profile_id = ? AND final_id = ? AND CAST(json_extract(result_json, '$.passed') AS INTEGER) = 1
       LIMIT 1`,
      [profileId, final.id],
    );
    if (!passedFinal) return;
  }

  await tx.run(
    `UPDATE local_enrollments SET status = 'completed', completed_at = COALESCE(completed_at, ?)
     WHERE profile_id = ? AND course_id = ? AND status = 'active'`,
    [now, profileId, courseId],
  );
}

export function openLocalAuthority(filePath = LOCAL_AUTHORITY_DATABASE_NAME, options: OpenLocalAuthorityOptions = {}): Promise<LocalAuthorityDatabase> {
  return LocalAuthorityDatabase.open(filePath, options);
}
