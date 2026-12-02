import type {
  BookmarkItem,
  CanonicalQuizSubmission,
  CourseId,
  CourseProgress,
  CourseSummary,
  IsoUtcTimestamp,
  LearningNote,
  LessonId,
  QuizDraft,
  QuizId,
  StudyPlanEvent,
  UserId,
  UserLevel,
  VerifiedQuizReceipt,
  VideoCheckpoint,
} from '@/contracts/models';
import { assertNoForbiddenSecrets } from './accountDbManager';
import type { SqliteDriver, SqliteExecutor } from './driver';

export interface DownloadMetadataRecord {
  readonly assetId: string;
  readonly lessonId: LessonId;
  readonly courseId: CourseId;
  readonly version: number;
  readonly checksum: string | null;
  readonly bytes: number | null;
  readonly localUri: string;
  readonly status: 'pending' | 'cached' | 'stale' | 'failed';
  readonly lastAccessedAt: IsoUtcTimestamp;
}

export interface EvictionOptions {
  readonly maxDownloadEntriesToKeep?: number;
  readonly maxCatalogEntriesToKeep?: number;
}

export interface EvictionResult {
  readonly evictedDownloads: number;
  readonly evictedCatalogCourses: number;
}

export interface LocalStoreOptions {
  readonly publicDb: SqliteDriver;
  readonly accountDb: SqliteDriver;
  readonly accountId: UserId;
}

/**
 * Account-scoped SQLite local-first store (`accountDb`) paired with
 * public/guest catalog cache (`publicDb`).
 */
export class LocalStore {
  private readonly publicDb: SqliteDriver;
  private readonly accountDb: SqliteDriver;
  private readonly accountId: UserId;

  constructor(options: LocalStoreOptions) {
    this.publicDb = options.publicDb;
    this.accountDb = options.accountDb;
    this.accountId = options.accountId;
  }

  /* ------------------------------------------------------------------------ */
  /* Public / Guest Catalog Cache (beun_public.db)                            */
  /* ------------------------------------------------------------------------ */

  async upsertCatalogCourses(courses: readonly CourseSummary[], cachedAt: IsoUtcTimestamp): Promise<void> {
    assertNoForbiddenSecrets(courses);
    await this.publicDb.withTransaction(async (tx) => {
      for (const course of courses) {
        await tx.run(
          `INSERT INTO catalog_courses (id, slug, payload_json, content_version, cached_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             slug = excluded.slug,
             payload_json = excluded.payload_json,
             content_version = excluded.content_version,
             cached_at = excluded.cached_at`,
          [course.id, course.slug, JSON.stringify(course), course.contentVersion, cachedAt],
        );
      }
    });
  }

  async listCatalogCourses(): Promise<readonly CourseSummary[]> {
    const rows = await this.publicDb.all<{ payload_json: string }>(
      'SELECT payload_json FROM catalog_courses ORDER BY cached_at DESC',
    );
    return rows.map((r) => JSON.parse(r.payload_json) as CourseSummary);
  }

  /* ------------------------------------------------------------------------ */
  /* Quiz Drafts, Immutable Submissions & Verified Receipts                   */
  /* ------------------------------------------------------------------------ */

  async saveQuizDraft(draft: QuizDraft): Promise<QuizDraft> {
    assertNoForbiddenSecrets(draft);
    await this.accountDb.run(
      `INSERT INTO quiz_drafts (account_id, quiz_id, quiz_version, client_attempt_id, state, answers_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id, quiz_id, quiz_version) DO UPDATE SET
         client_attempt_id = excluded.client_attempt_id,
         state = excluded.state,
         answers_json = excluded.answers_json,
         updated_at = excluded.updated_at`,
      [
        this.accountId,
        draft.quizId,
        draft.quizVersion,
        draft.clientAttemptId,
        draft.state,
        JSON.stringify(draft.answers),
        draft.updatedAt,
      ],
    );
    return draft;
  }

  async loadQuizDraft(quizId: QuizId, quizVersion: number): Promise<QuizDraft | null> {
    const row = await this.accountDb.get<{
      account_id: string;
      quiz_id: string;
      quiz_version: number;
      client_attempt_id: string;
      state: QuizDraft['state'];
      answers_json: string;
      updated_at: string;
    }>(
      `SELECT account_id, quiz_id, quiz_version, client_attempt_id, state, answers_json, updated_at
       FROM quiz_drafts
       WHERE account_id = ? AND quiz_id = ? AND quiz_version = ?`,
      [this.accountId, quizId, quizVersion],
    );
    if (!row) {
      return null;
    }
    return {
      accountId: row.account_id,
      quizId: row.quiz_id,
      quizVersion: row.quiz_version,
      clientAttemptId: row.client_attempt_id,
      state: row.state,
      answers: JSON.parse(row.answers_json) as QuizDraft['answers'],
      updatedAt: row.updated_at,
    };
  }

  async clearQuizDraft(quizId: QuizId, quizVersion: number): Promise<void> {
    await this.accountDb.run(
      'DELETE FROM quiz_drafts WHERE account_id = ? AND quiz_id = ? AND quiz_version = ?',
      [this.accountId, quizId, quizVersion],
    );
  }

  async lockQuizSubmissionInTx(
    tx: SqliteExecutor,
    submission: CanonicalQuizSubmission,
    lockedAt: IsoUtcTimestamp = new Date().toISOString(),
  ): Promise<void> {
    assertNoForbiddenSecrets(submission);
    await tx.run(
      `INSERT INTO quiz_submissions (client_attempt_id, account_id, quiz_id, quiz_version, request_hash, answers_json, locked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(client_attempt_id) DO NOTHING`,
      [
        submission.clientAttemptId,
        this.accountId,
        submission.quizId,
        submission.quizVersion,
        submission.requestHash,
        JSON.stringify(submission.answers),
        lockedAt,
      ],
    );
  }

  async lockQuizSubmission(
    submission: CanonicalQuizSubmission,
    lockedAt?: IsoUtcTimestamp,
  ): Promise<void> {
    await this.accountDb.withTransaction(async (tx) => {
      await this.lockQuizSubmissionInTx(tx, submission, lockedAt);
    });
  }

  async getLockedQuizSubmission(clientAttemptId: string): Promise<CanonicalQuizSubmission | null> {
    const row = await this.accountDb.get<{
      account_id: string;
      quiz_id: string;
      quiz_version: number;
      client_attempt_id: string;
      request_hash: string;
      answers_json: string;
    }>(
      `SELECT account_id, quiz_id, quiz_version, client_attempt_id, request_hash, answers_json
       FROM quiz_submissions
       WHERE client_attempt_id = ? AND account_id = ?`,
      [clientAttemptId, this.accountId],
    );
    if (!row) {
      return null;
    }
    return {
      accountId: row.account_id,
      quizId: row.quiz_id,
      quizVersion: row.quiz_version,
      clientAttemptId: row.client_attempt_id,
      requestHash: row.request_hash,
      answers: JSON.parse(row.answers_json) as CanonicalQuizSubmission['answers'],
    };
  }

  async saveVerifiedReceiptInTx(tx: SqliteExecutor, receipt: VerifiedQuizReceipt): Promise<void> {
    assertNoForbiddenSecrets(receipt);
    await tx.run(
      `INSERT INTO verified_receipts (client_attempt_id, account_id, quiz_id, quiz_version, receipt_json, verified_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(client_attempt_id) DO UPDATE SET
         receipt_json = excluded.receipt_json,
         verified_at = excluded.verified_at`,
      [
        receipt.clientAttemptId,
        this.accountId,
        receipt.quizId,
        receipt.quizVersion,
        JSON.stringify(receipt),
        receipt.verifiedAt,
      ],
    );
  }

  async saveVerifiedReceipt(receipt: VerifiedQuizReceipt): Promise<void> {
    await this.accountDb.withTransaction(async (tx) => {
      await this.saveVerifiedReceiptInTx(tx, receipt);
    });
  }

  async getVerifiedReceipt(clientAttemptId: string): Promise<VerifiedQuizReceipt | null> {
    const row = await this.accountDb.get<{ receipt_json: string }>(
      'SELECT receipt_json FROM verified_receipts WHERE client_attempt_id = ? AND account_id = ?',
      [clientAttemptId, this.accountId],
    );
    return row ? (JSON.parse(row.receipt_json) as VerifiedQuizReceipt) : null;
  }

  /* ------------------------------------------------------------------------ */
  /* Learning Notes (Durable + Tombstone)                                     */
  /* ------------------------------------------------------------------------ */

  async upsertNoteInTx(tx: SqliteExecutor, note: LearningNote): Promise<void> {
    assertNoForbiddenSecrets(note);
    await tx.run(
      `INSERT INTO learning_notes (id, profile_id, lesson_id, body, revision, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         body = excluded.body,
         revision = excluded.revision,
         deleted_at = excluded.deleted_at,
         updated_at = excluded.updated_at
       WHERE excluded.revision >= learning_notes.revision`,
      [
        note.id,
        this.accountId,
        note.lessonId,
        note.body,
        note.revision,
        note.deletedAt,
        note.createdAt,
        note.updatedAt,
      ],
    );
  }

  async upsertNoteLocal(note: LearningNote): Promise<void> {
    await this.accountDb.withTransaction(async (tx) => {
      await this.upsertNoteInTx(tx, note);
    });
  }

  async tombstoneNoteInTx(
    tx: SqliteExecutor,
    noteId: string,
    revision: number,
    deletedAt: IsoUtcTimestamp,
  ): Promise<void> {
    await tx.run(
      `UPDATE learning_notes
       SET deleted_at = ?, revision = ?, updated_at = ?
       WHERE id = ? AND profile_id = ? AND revision <= ?`,
      [deletedAt, revision, deletedAt, noteId, this.accountId, revision],
    );
  }

  async tombstoneNoteLocal(
    noteId: string,
    revision: number,
    deletedAt: IsoUtcTimestamp,
  ): Promise<void> {
    await this.accountDb.withTransaction(async (tx) => {
      await this.tombstoneNoteInTx(tx, noteId, revision, deletedAt);
    });
  }

  async getNoteLocal(noteId: string): Promise<LearningNote | null> {
    const row = await this.accountDb.get<{
      id: string;
      profile_id: string;
      lesson_id: string;
      body: string;
      revision: number;
      deleted_at: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, profile_id, lesson_id, body, revision, deleted_at, created_at, updated_at
       FROM learning_notes
       WHERE id = ? AND profile_id = ?`,
      [noteId, this.accountId],
    );
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      profileId: row.profile_id,
      lessonId: row.lesson_id,
      body: row.body,
      revision: row.revision,
      deletedAt: row.deleted_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async listNotesLocal(lessonId: LessonId, includeDeleted = false): Promise<readonly LearningNote[]> {
    const sql = includeDeleted
      ? `SELECT id, profile_id, lesson_id, body, revision, deleted_at, created_at, updated_at
         FROM learning_notes WHERE profile_id = ? AND lesson_id = ? ORDER BY updated_at DESC`
      : `SELECT id, profile_id, lesson_id, body, revision, deleted_at, created_at, updated_at
         FROM learning_notes WHERE profile_id = ? AND lesson_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC`;
    const rows = await this.accountDb.all<{
      id: string;
      profile_id: string;
      lesson_id: string;
      body: string;
      revision: number;
      deleted_at: string | null;
      created_at: string;
      updated_at: string;
    }>(sql, [this.accountId, lessonId]);

    return rows.map((row) => ({
      id: row.id,
      profileId: row.profile_id,
      lessonId: row.lesson_id,
      body: row.body,
      revision: row.revision,
      deletedAt: row.deleted_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async mergeServerNotes(lessonId: LessonId, notes: readonly LearningNote[]): Promise<readonly LearningNote[]> {
    return this.accountDb.withTransaction(async (tx) => {
      const pending = await tx.all<{
        id: string; profile_id: string; lesson_id: string; body: string; revision: number;
        deleted_at: string | null; created_at: string; updated_at: string;
      }>(`SELECT n.id, n.profile_id, n.lesson_id, n.body, n.revision, n.deleted_at, n.created_at, n.updated_at
          FROM learning_notes n WHERE n.profile_id = ? AND n.lesson_id = ? AND EXISTS (
            SELECT 1 FROM outbox o WHERE o.account_id = n.profile_id AND o.entity_id = n.id
            AND o.kind IN ('note_upsert', 'note_delete') AND o.status != 'VERIFIED'
          )`, [this.accountId, lessonId]);
      const pendingIds = new Set(pending.map((row) => row.id));
      for (const note of notes) {
        if (note.profileId === this.accountId && note.lessonId === lessonId && !pendingIds.has(note.id)) {
          await this.upsertNoteInTx(tx, note);
        }
      }
      const visible = notes.filter((note) => note.profileId === this.accountId && note.lessonId === lessonId && !pendingIds.has(note.id));
      for (const row of pending) {
        if (!row.deleted_at) visible.push({ id: row.id, profileId: row.profile_id, lessonId: row.lesson_id,
          body: row.body, revision: row.revision, deletedAt: row.deleted_at, createdAt: row.created_at, updatedAt: row.updated_at });
      }
      return visible.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });
  }

  /* ------------------------------------------------------------------------ */
  /* Calendar / Study Plans (Timezone + Tombstone + Partial Batch Safe)       */
  /* ------------------------------------------------------------------------ */

  async upsertStudyPlanInTx(tx: SqliteExecutor, plan: StudyPlanEvent): Promise<void> {
    assertNoForbiddenSecrets(plan);
    await tx.run(
      `INSERT INTO study_plans (
         id, profile_id, title, notes, course_id, lesson_id, starts_at_utc,
         duration_minutes, timezone, status, revision, deleted_at, created_at, updated_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         notes = excluded.notes,
         course_id = excluded.course_id,
         lesson_id = excluded.lesson_id,
         starts_at_utc = excluded.starts_at_utc,
         duration_minutes = excluded.duration_minutes,
         timezone = excluded.timezone,
         status = excluded.status,
         revision = excluded.revision,
         deleted_at = excluded.deleted_at,
         updated_at = excluded.updated_at
       WHERE excluded.revision >= study_plans.revision`,
      [
        plan.id,
        this.accountId,
        plan.title,
        plan.notes,
        plan.courseId,
        plan.lessonId,
        plan.startsAtUtc,
        plan.durationMinutes,
        plan.timezone,
        plan.status,
        plan.revision,
        plan.deletedAt,
        plan.createdAt,
        plan.updatedAt,
      ],
    );
  }

  async upsertStudyPlanLocal(plan: StudyPlanEvent): Promise<void> {
    await this.accountDb.withTransaction(async (tx) => {
      await this.upsertStudyPlanInTx(tx, plan);
    });
  }

  async mergeServerStudyPlansPartial(plans: readonly StudyPlanEvent[]): Promise<void> {
    await this.accountDb.withTransaction(async (tx) => {
      for (const plan of plans) {
        await this.upsertStudyPlanInTx(tx, plan);
      }
    });
  }

  async tombstoneStudyPlanLocal(
    planId: string,
    revision: number,
    deletedAt: IsoUtcTimestamp,
  ): Promise<void> {
    await this.accountDb.run(
      `UPDATE study_plans
       SET deleted_at = ?, revision = ?, updated_at = ?
       WHERE id = ? AND profile_id = ? AND revision <= ?`,
      [deletedAt, revision, deletedAt, planId, this.accountId, revision],
    );
  }

  async listStudyPlansLocal(includeDeleted = false): Promise<readonly StudyPlanEvent[]> {
    const sql = includeDeleted
      ? 'SELECT * FROM study_plans WHERE profile_id = ? ORDER BY starts_at_utc ASC'
      : 'SELECT * FROM study_plans WHERE profile_id = ? AND deleted_at IS NULL ORDER BY starts_at_utc ASC';
    const rows = await this.accountDb.all<{
      id: string;
      profile_id: string;
      title: string;
      notes: string | null;
      course_id: string | null;
      lesson_id: string | null;
      starts_at_utc: string;
      duration_minutes: number;
      timezone: string;
      status: StudyPlanEvent['status'];
      revision: number;
      deleted_at: string | null;
      created_at: string;
      updated_at: string;
    }>(sql, [this.accountId]);

    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      title: r.title,
      notes: r.notes,
      courseId: r.course_id,
      lessonId: r.lesson_id,
      startsAtUtc: r.starts_at_utc,
      durationMinutes: r.duration_minutes,
      timezone: r.timezone,
      status: r.status,
      revision: r.revision,
      deletedAt: r.deleted_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  /* ------------------------------------------------------------------------ */
  /* Bookmarks, Video Checkpoints, Progress & XP Read Cache                   */
  /* ------------------------------------------------------------------------ */

  async upsertBookmarkLocal(bookmark: BookmarkItem): Promise<void> {
    assertNoForbiddenSecrets(bookmark);
    await this.accountDb.run(
      `INSERT INTO bookmarks (id, profile_id, item_type, item_id, bookmarked, revision, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(profile_id, item_type, item_id) DO UPDATE SET
         bookmarked = excluded.bookmarked,
         revision = excluded.revision,
         updated_at = excluded.updated_at
       WHERE excluded.revision >= bookmarks.revision`,
      [
        bookmark.id,
        this.accountId,
        bookmark.itemType,
        bookmark.itemId,
        bookmark.bookmarked ? 1 : 0,
        bookmark.revision,
        bookmark.updatedAt,
      ],
    );
  }

  async listBookmarksLocal(): Promise<readonly BookmarkItem[]> {
    const rows = await this.accountDb.all<{
      id: string;
      profile_id: string;
      item_type: 'course' | 'lesson';
      item_id: string;
      bookmarked: number;
      revision: number;
      updated_at: string;
    }>('SELECT * FROM bookmarks WHERE profile_id = ? AND bookmarked = 1', [this.accountId]);
    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      itemType: r.item_type,
      itemId: r.item_id,
      bookmarked: r.bookmarked === 1,
      revision: r.revision,
      updatedAt: r.updated_at,
    }));
  }

  async saveVideoCheckpointLocal(checkpoint: VideoCheckpoint): Promise<void> {
    assertNoForbiddenSecrets(checkpoint);
    await this.accountDb.run(
      `INSERT INTO video_checkpoints (lesson_id, account_id, position_seconds, revision, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(lesson_id) DO UPDATE SET
         position_seconds = excluded.position_seconds,
         revision = excluded.revision,
         updated_at = excluded.updated_at
       WHERE excluded.revision > video_checkpoints.revision`,
      [
        checkpoint.lessonId,
        this.accountId,
        checkpoint.positionSeconds,
        checkpoint.revision,
        checkpoint.updatedAt,
      ],
    );
  }

  async getVideoCheckpointLocal(lessonId: LessonId): Promise<VideoCheckpoint | null> {
    const row = await this.accountDb.get<{
      lesson_id: string;
      position_seconds: number;
      revision: number;
      updated_at: string;
    }>(
      'SELECT lesson_id, position_seconds, revision, updated_at FROM video_checkpoints WHERE lesson_id = ? AND account_id = ?',
      [lessonId, this.accountId],
    );
    if (!row) {
      return null;
    }
    return {
      lessonId: row.lesson_id,
      positionSeconds: row.position_seconds,
      revision: row.revision,
      updatedAt: row.updated_at,
    };
  }

  async saveProgressSnapshot(progress: CourseProgress, updatedAt: IsoUtcTimestamp): Promise<void> {
    assertNoForbiddenSecrets(progress);
    await this.accountDb.run(
      `INSERT INTO course_progress_cache (course_id, account_id, payload_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(course_id) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`,
      [progress.courseId, this.accountId, JSON.stringify(progress), updatedAt],
    );
  }

  async getProgressSnapshot(courseId: CourseId): Promise<CourseProgress | null> {
    const row = await this.accountDb.get<{ payload_json: string }>(
      'SELECT payload_json FROM course_progress_cache WHERE course_id = ? AND account_id = ?',
      [courseId, this.accountId],
    );
    return row ? (JSON.parse(row.payload_json) as CourseProgress) : null;
  }

  async saveXpReadCache(level: UserLevel): Promise<void> {
    assertNoForbiddenSecrets(level);
    await this.accountDb.run(
      `INSERT INTO xp_read_cache (profile_id, payload_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(profile_id) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`,
      [this.accountId, JSON.stringify(level), level.updatedAt],
    );
  }

  async getXpReadCache(): Promise<UserLevel | null> {
    const row = await this.accountDb.get<{ payload_json: string }>(
      'SELECT payload_json FROM xp_read_cache WHERE profile_id = ?',
      [this.accountId],
    );
    return row ? (JSON.parse(row.payload_json) as UserLevel) : null;
  }

  /* ------------------------------------------------------------------------ */
  /* Downloads Metadata & Safe Non-Durable Cache Eviction                     */
  /* ------------------------------------------------------------------------ */

  async upsertDownloadMetadata(record: DownloadMetadataRecord): Promise<void> {
    assertNoForbiddenSecrets(record);
    await this.accountDb.run(
      `INSERT INTO downloads_metadata (
         asset_id, lesson_id, course_id, version, checksum, bytes, local_uri, status, last_accessed_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(asset_id) DO UPDATE SET
         version = excluded.version,
         checksum = excluded.checksum,
         bytes = excluded.bytes,
         local_uri = excluded.local_uri,
         status = excluded.status,
         last_accessed_at = excluded.last_accessed_at`,
      [
        record.assetId,
        record.lessonId,
        record.courseId,
        record.version,
        record.checksum,
        record.bytes,
        record.localUri,
        record.status,
        record.lastAccessedAt,
      ],
    );
  }

  async listDownloadsMetadata(): Promise<readonly DownloadMetadataRecord[]> {
    const rows = await this.accountDb.all<{
      asset_id: string;
      lesson_id: string;
      course_id: string;
      version: number;
      checksum: string | null;
      bytes: number | null;
      local_uri: string;
      status: DownloadMetadataRecord['status'];
      last_accessed_at: string;
    }>('SELECT * FROM downloads_metadata ORDER BY last_accessed_at DESC');
    return rows.map((r) => ({
      assetId: r.asset_id,
      lessonId: r.lesson_id,
      courseId: r.course_id,
      version: r.version,
      checksum: r.checksum,
      bytes: r.bytes,
      localUri: r.local_uri,
      status: r.status,
      lastAccessedAt: r.last_accessed_at,
    }));
  }

  /**
   * Evicts ONLY non-durable cache entries (oldest downloads metadata and/or catalog cache).
   * Never deletes durable outbox, quiz drafts, locked submissions, notes, or study plans.
   */
  async evictNonDurableCache(options: EvictionOptions): Promise<EvictionResult> {
    let evictedDownloads = 0;
    let evictedCatalogCourses = 0;

    if (options.maxDownloadEntriesToKeep !== undefined) {
      const keep = Math.max(0, options.maxDownloadEntriesToKeep);
      const res = await this.accountDb.run(
        `DELETE FROM downloads_metadata
         WHERE asset_id NOT IN (
           SELECT asset_id FROM downloads_metadata
           ORDER BY last_accessed_at DESC
           LIMIT ?
         )`,
        [keep],
      );
      evictedDownloads = res.changes;
    }

    if (options.maxCatalogEntriesToKeep !== undefined) {
      const keep = Math.max(0, options.maxCatalogEntriesToKeep);
      const res = await this.publicDb.run(
        `DELETE FROM catalog_courses
         WHERE id NOT IN (
           SELECT id FROM catalog_courses
           ORDER BY cached_at DESC
           LIMIT ?
         )`,
        [keep],
      );
      evictedCatalogCourses = res.changes;
    }

    return { evictedDownloads, evictedCatalogCourses };
  }
}
