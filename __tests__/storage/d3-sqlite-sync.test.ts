import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { AppError } from '@/contracts/errors';
import type {
  CanonicalQuizSubmission,
  LearningNote,
  OutboxRecord,
  QuizDraft,
  StudyPlanEvent,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import {
  AccountDbManager,
  LocalStore,
  NodeSqliteDriver,
  assertNoForbiddenSecrets,
  checkIntegrity,
  getSchemaVersion,
  runMigrations,
  type SqliteDriver,
} from '@/storage';
import {
  SqliteOutboxRepository,
  SyncCoordinator,
  reconcilePartialNotesBatch,
  resolveLessonCompletion,
  resolveNoteConflict,
  resolveVideoPosition,
  type SyncTransport,
} from '@/sync';

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function cleanupDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

describe('D3 — SQLite Local-First, Outbox, Migrations & Sync Coordinator', () => {
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = createTempDir('beun-d3-');
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        cleanupDir(dir);
      }
    }
  });

  test('1. migrates v1 fixture database forward to latest version without data loss and passes integrity_check', async () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, 'legacy_v1.db');

    // Create a real v1 SQLite database fixture before running v2+ migrations
    const v1Driver = await NodeSqliteDriver.open(dbPath);
    await v1Driver.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS quiz_drafts (
        account_id TEXT NOT NULL,
        quiz_id TEXT NOT NULL,
        quiz_version INTEGER NOT NULL,
        client_attempt_id TEXT NOT NULL,
        state TEXT NOT NULL,
        answers_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (account_id, quiz_id, quiz_version)
      );
      CREATE TABLE IF NOT EXISTS learning_notes (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        lesson_id TEXT NOT NULL,
        body TEXT NOT NULL,
        revision INTEGER NOT NULL,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO schema_migrations (version, applied_at) VALUES (1, '2026-01-01T00:00:00.000Z');
      INSERT INTO quiz_drafts (account_id, quiz_id, quiz_version, client_attempt_id, state, answers_json, updated_at)
      VALUES ('acc-1', 'quiz-1', 1, 'att-1', 'DRAFT', '{"q1":{"type":"single","selectedOptionId":"opt-1"}}', '2026-01-01T00:00:00.000Z');
      INSERT INTO learning_notes (id, profile_id, lesson_id, body, revision, deleted_at, created_at, updated_at)
      VALUES ('note-1', 'acc-1', 'lesson-1', 'v1 preserved note', 1, NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    `);
    await v1Driver.close();

    // Reopen and migrate forward
    const migratedDriver = await NodeSqliteDriver.open(dbPath);
    const result = await runMigrations(migratedDriver);

    expect(result.fromVersion).toBe(1);
    expect(result.toVersion).toBeGreaterThanOrEqual(2);
    expect(result.integrityOk).toBe(true);
    expect(await getSchemaVersion(migratedDriver)).toBe(result.toVersion);
    expect(await checkIntegrity(migratedDriver)).toBe(true);

    const fkRow = await migratedDriver.get<{ foreign_keys: number }>('PRAGMA foreign_keys');
    expect(fkRow?.foreign_keys).toBe(1);

    // Verify v1 rows survived without destructive reset
    const draft = await migratedDriver.get<{ answers_json: string }>(
      'SELECT answers_json FROM quiz_drafts WHERE account_id = ? AND quiz_id = ?',
      ['acc-1', 'quiz-1'],
    );
    expect(draft?.answers_json).toContain('opt-1');

    const note = await migratedDriver.get<{ body: string }>(
      'SELECT body FROM learning_notes WHERE id = ?',
      ['note-1'],
    );
    expect(note?.body).toBe('v1 preserved note');

    await migratedDriver.close();
  });

  test('2. persists quiz drafts, deleted answers, and note tombstones across process restart', async () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, 'beun_user_acc-restart.db');
    const pubPath = path.join(dir, 'beun_public.db');

    // Session 1: write draft with q1 & q2, then delete q2; write note & tombstone another note
    const pub1 = await NodeSqliteDriver.open(pubPath);
    const acc1 = await NodeSqliteDriver.open(dbPath);
    await runMigrations(pub1);
    await runMigrations(acc1);

    const store1 = new LocalStore({ publicDb: pub1, accountDb: acc1, accountId: 'acc-restart' });
    const draft1: QuizDraft = {
      accountId: 'acc-restart',
      quizId: 'quiz-10',
      quizVersion: 2,
      clientAttemptId: 'attempt-10',
      state: 'DRAFT',
      answers: {
        q1: { type: 'single', selectedOptionId: 'opt-a' },
        q2: { type: 'fill', text: 'Silinecek cevap' },
      },
      updatedAt: '2026-11-26T10:00:00.000Z',
    };
    await store1.saveQuizDraft(draft1);

    // Delete q2 answer
    await store1.saveQuizDraft({
      ...draft1,
      answers: { q1: { type: 'single', selectedOptionId: 'opt-a' } },
      updatedAt: '2026-11-26T10:01:00.000Z',
    });

    await store1.upsertNoteLocal({
      id: 'note-deleted',
      profileId: 'acc-restart',
      lessonId: 'lesson-1',
      body: 'To be tombstoned',
      revision: 1,
      deletedAt: null,
      createdAt: '2026-11-26T10:00:00.000Z',
      updatedAt: '2026-11-26T10:00:00.000Z',
    });
    await store1.tombstoneNoteLocal('note-deleted', 2, '2026-11-26T10:02:00.000Z');

    await acc1.close();
    await pub1.close();

    // Session 2: reopen from disk (simulates app kill / restart)
    const pub2 = await NodeSqliteDriver.open(pubPath);
    const acc2 = await NodeSqliteDriver.open(dbPath);
    const store2 = new LocalStore({ publicDb: pub2, accountDb: acc2, accountId: 'acc-restart' });

    const loadedDraft = await store2.loadQuizDraft('quiz-10', 2);
    expect(loadedDraft).not.toBeNull();
    expect(loadedDraft?.answers.q1).toEqual({ type: 'single', selectedOptionId: 'opt-a' });
    expect(loadedDraft?.answers.q2).toBeUndefined();

    const visibleNotes = await store2.listNotesLocal('lesson-1');
    expect(visibleNotes).toHaveLength(0);

    const rawNote = await store2.getNoteLocal('note-deleted');
    expect(rawNote?.deletedAt).toBe('2026-11-26T10:02:00.000Z');
    expect(rawNote?.revision).toBe(2);

    await acc2.close();
    await pub2.close();
  });

  test('3. atomically commits draft/note write and outbox enqueue in one transaction, rolling back both on failure', async () => {
    const dir = makeTempDir();
    const pub = await NodeSqliteDriver.open(path.join(dir, 'beun_public.db'));
    const acc = await NodeSqliteDriver.open(path.join(dir, 'beun_user_acc-tx.db'));
    await runMigrations(pub);
    await runMigrations(acc);

    const store = new LocalStore({ publicDb: pub, accountDb: acc, accountId: 'acc-tx' });
    const outbox = new SqliteOutboxRepository(acc);

    // Failing transaction must roll back both note and outbox
    await expect(
      acc.withTransaction(async (tx) => {
        await store.upsertNoteInTx(tx, {
          id: 'note-rollback',
          profileId: 'acc-tx',
          lessonId: 'lesson-1',
          body: 'Should roll back',
          revision: 1,
          deletedAt: null,
          createdAt: '2026-11-26T10:00:00.000Z',
          updatedAt: '2026-11-26T10:00:00.000Z',
        });
        await outbox.enqueueInTx(tx, {
          operationId: 'op-rollback',
          accountId: 'acc-tx',
          entityId: 'note-rollback',
          kind: 'note_upsert',
          payload: { noteId: 'note-rollback', body: 'Should roll back' },
          payloadHash: 'hash-rb',
          revision: 1,
        });
        throw new Error('Simulated mid-transaction crash');
      }),
    ).rejects.toThrow('Simulated mid-transaction crash');

    expect(await store.getNoteLocal('note-rollback')).toBeNull();
    const snap = await outbox.getStatusSnapshot('acc-tx');
    expect(snap.ok).toBe(true);
    if (snap.ok) {
      expect(snap.data).toMatchObject({ pendingCount: 0, inFlightCount: 0 });
    }

    // Successful atomic transaction persists both
    await acc.withTransaction(async (tx) => {
      await store.upsertNoteInTx(tx, {
        id: 'note-commit',
        profileId: 'acc-tx',
        lessonId: 'lesson-1',
        body: 'Committed atomically',
        revision: 1,
        deletedAt: null,
        createdAt: '2026-11-26T10:01:00.000Z',
        updatedAt: '2026-11-26T10:01:00.000Z',
      });
      await outbox.enqueueInTx(tx, {
        operationId: 'op-commit',
        accountId: 'acc-tx',
        entityId: 'note-commit',
        kind: 'note_upsert',
        payload: { noteId: 'note-commit', body: 'Committed atomically' },
        payloadHash: 'hash-ok',
        revision: 1,
      });
    });

    expect((await store.getNoteLocal('note-commit'))?.body).toBe('Committed atomically');
    const snapAfter = await outbox.getStatusSnapshot('acc-tx');
    expect(snapAfter.ok && snapAfter.data.pendingCount).toBe(1);

    await acc.close();
    await pub.close();
  });

  test('4. recovers stale IN_FLIGHT with same operationId/payloadHash, applies backoff, and stops on TERMINAL error', async () => {
    const dir = makeTempDir();
    const pub = await NodeSqliteDriver.open(path.join(dir, 'beun_public.db'));
    const acc = await NodeSqliteDriver.open(path.join(dir, 'beun_user_acc-retry.db'));
    await runMigrations(pub);
    await runMigrations(acc);

    const store = new LocalStore({ publicDb: pub, accountDb: acc, accountId: 'acc-retry' });
    const outbox = new SqliteOutboxRepository(acc);

    await outbox.enqueue({
      operationId: 'op-stale',
      accountId: 'acc-retry',
      entityId: 'note-1',
      kind: 'note_upsert',
      payload: { body: 'hello' },
      payloadHash: 'hash-stale-1',
      revision: 1,
    });
    // Claim it to move to IN_FLIGHT, then backdate updated_at to simulate stale crash
    await outbox.claimNextBatch('acc-retry', 10);
    await acc.run(
      `UPDATE outbox SET updated_at = '2026-11-26T08:00:00.000Z' WHERE operation_id = ?`,
      ['op-stale'],
    );

    await outbox.enqueue({
      operationId: 'op-forbidden',
      accountId: 'acc-retry',
      entityId: 'lesson-99',
      kind: 'lesson_complete',
      payload: { lessonId: 'lesson-99' },
      payloadHash: 'hash-forb-1',
      revision: 1,
    });

    const dispatched: { operationId: string; payloadHash: string }[] = [];
    const transport: SyncTransport = {
      async execute(record) {
        dispatched.push({ operationId: record.operationId, payloadHash: record.payloadHash });
        if (record.operationId === 'op-stale') {
          return {
            ok: false,
            error: new AppError({
              code: 'NETWORK',
              messageKey: 'sync.network',
              safeMessage: 'Offline',
            }),
          };
        }
        return {
          ok: false,
          error: new AppError({
            code: 'FORBIDDEN',
            messageKey: 'sync.forbidden',
            safeMessage: 'Not enrolled',
          }),
        };
      },
    };

    const coordinator = new SyncCoordinator({
      accountId: 'acc-retry',
      db: acc,
      outbox,
      localStore: store,
      transport,
      random: () => 0.5,
    });

    const summary = await coordinator.syncOnce({
      now: new Date('2026-11-26T10:00:00.000Z'),
      staleInFlightMs: 60_000,
    });

    expect(summary.recoveredStaleCount).toBe(1);
    expect(dispatched).toEqual(
      expect.arrayContaining([
        { operationId: 'op-stale', payloadHash: 'hash-stale-1' },
        { operationId: 'op-forbidden', payloadHash: 'hash-forb-1' },
      ]),
    );

    const staleRec = await outbox.getRecord('op-stale', 'acc-retry');
    expect(staleRec?.status).toBe('RETRYABLE');
    expect(staleRec?.operationId).toBe('op-stale');
    expect(staleRec?.payloadHash).toBe('hash-stale-1');
    expect(staleRec?.nextRetryAt).not.toBeNull();
    expect(new Date(staleRec!.nextRetryAt!).getTime()).toBeGreaterThan(
      new Date('2026-11-26T10:00:00.000Z').getTime(),
    );

    const forbRec = await outbox.getRecord('op-forbidden', 'acc-retry');
    expect(forbRec?.status).toBe('TERMINAL');
    expect(forbRec?.lastErrorCode).toBe('FORBIDDEN');

    // Second sync immediately should NOT dispatch op-forbidden (TERMINAL) or op-stale (backoff not elapsed)
    dispatched.length = 0;
    await coordinator.syncOnce({ now: new Date('2026-11-26T10:00:01.000Z') });
    expect(dispatched).toHaveLength(0);

    await acc.close();
    await pub.close();
  });

  test('5. concurrent/stale ack race: rev=1 ack does NOT overwrite or delete newer local rev=2 mutation', async () => {
    const dir = makeTempDir();
    const pub = await NodeSqliteDriver.open(path.join(dir, 'beun_public.db'));
    const acc = await NodeSqliteDriver.open(path.join(dir, 'beun_user_acc-race.db'));
    await runMigrations(pub);
    await runMigrations(acc);

    const outbox = new SqliteOutboxRepository(acc);
    await outbox.enqueue({
      operationId: 'op-note-rev',
      accountId: 'acc-race',
      entityId: 'note-race',
      kind: 'note_upsert',
      payload: { body: 'rev 1' },
      payloadHash: 'hash-r1',
      revision: 1,
    });

    // Simulate coordinator claiming rev=1
    const claimed = await outbox.claimNextBatch('acc-race', 10);
    expect(claimed.ok && claimed.data).toHaveLength(1);

    // While rev=1 is in-flight, user edits note to rev=2
    await outbox.enqueue({
      operationId: 'op-note-rev',
      accountId: 'acc-race',
      entityId: 'note-race',
      kind: 'note_upsert',
      payload: { body: 'rev 2' },
      payloadHash: 'hash-r2',
      revision: 2,
    });

    // Now stale ack for rev=1 arrives -> MUST NOT mark rev=2 as VERIFIED
    await outbox.markVerified({
      operationId: 'op-note-rev',
      accountId: 'acc-race',
      expectedRevision: 1,
      verifiedAtUtc: '2026-11-26T10:05:00.000Z',
    });

    const current = await outbox.getRecord('op-note-rev', 'acc-race');
    expect(current?.revision).toBe(2);
    expect(current?.status).toBe('PENDING');
    expect(current?.payloadHash).toBe('hash-r2');

    const status = await outbox.getStatusSnapshot('acc-race');
    expect(status.ok && status.data.pendingCount).toBe(1);

    await acc.close();
    await pub.close();
  });

  test('6. partial server batch response never deletes unseen local notes or study plans', async () => {
    const dir = makeTempDir();
    const pub = await NodeSqliteDriver.open(path.join(dir, 'beun_public.db'));
    const acc = await NodeSqliteDriver.open(path.join(dir, 'beun_user_acc-partial.db'));
    await runMigrations(pub);
    await runMigrations(acc);

    const store = new LocalStore({ publicDb: pub, accountDb: acc, accountId: 'acc-partial' });

    const noteA: LearningNote = {
      id: 'note-a',
      profileId: 'acc-partial',
      lessonId: 'lesson-1',
      body: 'Local Note A',
      revision: 1,
      deletedAt: null,
      createdAt: '2026-11-26T09:00:00.000Z',
      updatedAt: '2026-11-26T09:00:00.000Z',
    };
    const noteB: LearningNote = {
      id: 'note-b',
      profileId: 'acc-partial',
      lessonId: 'lesson-1',
      body: 'Local Unsynced Note B',
      revision: 2,
      deletedAt: null,
      createdAt: '2026-11-26T09:05:00.000Z',
      updatedAt: '2026-11-26T09:05:00.000Z',
    };
    await store.upsertNoteLocal(noteA);
    await store.upsertNoteLocal(noteB);

    // Server returns only noteA in partial response
    const reconciled = reconcilePartialNotesBatch([noteA, noteB], [
      { ...noteA, body: 'Server Updated Note A', revision: 2, updatedAt: '2026-11-26T09:10:00.000Z' },
    ]);
    for (const item of reconciled.merged) {
      await store.upsertNoteLocal(item);
    }

    const notesAfter = await store.listNotesLocal('lesson-1');
    expect(notesAfter.map((n) => n.id).sort()).toEqual(['note-a', 'note-b']);
    expect(notesAfter.find((n) => n.id === 'note-a')?.body).toBe('Server Updated Note A');
    expect(notesAfter.find((n) => n.id === 'note-b')?.body).toBe('Local Unsynced Note B');

    // Same invariant for partial calendar study plans
    const plan1: StudyPlanEvent = {
      id: 'plan-1',
      profileId: 'acc-partial',
      title: 'Morning Study',
      notes: null,
      courseId: 'course-1',
      lessonId: null,
      startsAtUtc: '2026-11-26T08:00:00.000Z',
      durationMinutes: 45,
      timezone: 'Europe/Istanbul',
      status: 'planned',
      revision: 1,
      deletedAt: null,
      createdAt: '2026-11-26T07:00:00.000Z',
      updatedAt: '2026-11-26T07:00:00.000Z',
    };
    const plan2: StudyPlanEvent = {
      ...plan1,
      id: 'plan-2',
      title: 'Evening Study (Out of Range)',
      startsAtUtc: '2026-11-28T18:00:00.000Z',
    };
    await store.upsertStudyPlanLocal(plan1);
    await store.upsertStudyPlanLocal(plan2);

    await store.mergeServerStudyPlansPartial([{ ...plan1, title: 'Updated Morning Study', revision: 2 }]);
    const plansAfter = await store.listStudyPlansLocal();
    expect(plansAfter.map((p) => p.id).sort()).toEqual(['plan-1', 'plan-2']);

    await acc.close();
    await pub.close();
  });

  test('7. lost-response quiz replay persists receipt and marks outbox VERIFIED atomically without fake local XP', async () => {
    const dir = makeTempDir();
    const pub = await NodeSqliteDriver.open(path.join(dir, 'beun_public.db'));
    const acc = await NodeSqliteDriver.open(path.join(dir, 'beun_user_acc-quiz.db'));
    await runMigrations(pub);
    await runMigrations(acc);

    const store = new LocalStore({ publicDb: pub, accountDb: acc, accountId: 'acc-quiz' });
    const outbox = new SqliteOutboxRepository(acc);

    const submission: CanonicalQuizSubmission = {
      accountId: 'acc-quiz',
      quizId: 'quiz-1',
      quizVersion: 1,
      clientAttemptId: 'attempt-replay-1',
      requestHash: 'sha256-deadbeef',
      answers: { q1: { type: 'single', selectedOptionId: 'opt-1' } },
    };

    await acc.withTransaction(async (tx) => {
      await store.lockQuizSubmissionInTx(tx, submission);
      await outbox.enqueueInTx(tx, {
        operationId: 'attempt-replay-1',
        accountId: 'acc-quiz',
        entityId: 'quiz-1',
        kind: 'quiz_submit',
        payload: submission,
        payloadHash: submission.requestHash,
        revision: 1,
      });
    });

    const serverReceipt: VerifiedQuizReceipt = {
      attemptId: 'srv-attempt-1',
      clientAttemptId: 'attempt-replay-1',
      accountId: 'acc-quiz',
      quizId: 'quiz-1',
      quizVersion: 1,
      requestHash: 'sha256-deadbeef',
      score: 10,
      maxScore: 10,
      percent: 100,
      passPercent: 70,
      passed: true,
      xpAwarded: 50,
      lessonCompleted: true,
      verifiedAt: '2026-11-26T10:10:00.000Z',
      outcomes: [
        {
          questionId: 'q1',
          correct: true,
          pointsAwarded: 10,
          maxPoints: 10,
          explanation: 'Verified by server',
        },
      ],
    };

    let calls = 0;
    const transport: SyncTransport = {
      async execute(record: OutboxRecord) {
        calls += 1;
        if (calls === 1) {
          // First attempt times out after server processed it (lost response)
          return {
            ok: false,
            error: new AppError({
              code: 'UNKNOWN',
              messageKey: 'sync.timeout',
              safeMessage: 'Timeout',
            }),
          };
        }
        expect(record.operationId).toBe('attempt-replay-1');
        expect(record.payloadHash).toBe('sha256-deadbeef');
        return { ok: true, receipt: serverReceipt };
      },
    };

    const coordinator = new SyncCoordinator({
      accountId: 'acc-quiz',
      db: acc,
      outbox,
      localStore: store,
      transport,
      random: () => 0,
    });

    // Run 1: lost response -> RETRYABLE, 0 local XP fabricated
    await coordinator.syncOnce({ now: new Date('2026-11-26T10:10:00.000Z') });
    expect(await store.getVerifiedReceipt('attempt-replay-1')).toBeNull();
    expect((await outbox.getRecord('attempt-replay-1', 'acc-quiz'))?.status).toBe('RETRYABLE');

    // Run 2 (after backoff): duplicate replay returns stored receipt -> atomic receipt + VERIFIED
    await coordinator.syncOnce({ now: new Date('2026-11-26T10:15:00.000Z') });
    const storedReceipt = await store.getVerifiedReceipt('attempt-replay-1');
    expect(storedReceipt?.xpAwarded).toBe(50);
    expect(storedReceipt?.passed).toBe(true);
    expect((await outbox.getRecord('attempt-replay-1', 'acc-quiz'))?.status).toBe('VERIFIED');

    const status = await outbox.getStatusSnapshot('acc-quiz');
    expect(status.ok && status.data.pendingCount).toBe(0);

    await acc.close();
    await pub.close();
  });

  test('8. account switch / logout isolates DBs, cancels in-flight sync, and never replays A queue under B', async () => {
    const dir = makeTempDir();
    const manager = new AccountDbManager({
      baseDir: dir,
      openDriver: async (filePath) => {
        const d = await NodeSqliteDriver.open(filePath);
        await runMigrations(d);
        return d;
      },
    });

    const pubDb = await manager.getPublicDb();
    const dbA = await manager.openAccountDb('account-a');
    const storeA = new LocalStore({ publicDb: pubDb, accountDb: dbA, accountId: 'account-a' });
    const outboxA = new SqliteOutboxRepository(dbA);

    await storeA.upsertNoteLocal({
      id: 'note-a-secret',
      profileId: 'account-a',
      lessonId: 'lesson-1',
      body: 'Account A private note',
      revision: 1,
      deletedAt: null,
      createdAt: '2026-11-26T10:00:00.000Z',
      updatedAt: '2026-11-26T10:00:00.000Z',
    });
    await outboxA.enqueue({
      operationId: 'op-a-1',
      accountId: 'account-a',
      entityId: 'note-a-secret',
      kind: 'note_upsert',
      payload: { body: 'Account A private note' },
      payloadHash: 'hash-a1',
      revision: 1,
    });

    let cancelTriggered = false;
    manager.registerCancelHandler('account-a', () => {
      cancelTriggered = true;
    });

    // Switch to Account B
    const dbB = await manager.switchAccount('account-b');
    expect(cancelTriggered).toBe(true);
    expect(dbB).not.toBeNull();
    expect(manager.getActiveAccountId()).toBe('account-b');

    const storeB = new LocalStore({ publicDb: pubDb, accountDb: dbB!, accountId: 'account-b' });
    const outboxB = new SqliteOutboxRepository(dbB!);

    // B cannot see A's notes or A's outbox
    expect(await storeB.listNotesLocal('lesson-1')).toHaveLength(0);
    const snapB = await outboxB.getStatusSnapshot('account-b');
    expect(snapB.ok && snapB.data.pendingCount).toBe(0);

    // Running sync under B never executes A's queue
    const executedUnderB: string[] = [];
    const coordB = new SyncCoordinator({
      accountId: 'account-b',
      db: dbB!,
      outbox: outboxB,
      localStore: storeB,
      transport: {
        async execute(rec) {
          executedUnderB.push(rec.operationId);
          return { ok: true };
        },
      },
    });
    await coordB.syncOnce();
    expect(executedUnderB).toHaveLength(0);

    // Forbidden secret guard rejects answer keys & tokens in SQLite
    expect(() =>
      assertNoForbiddenSecrets({
        questionId: 'q1',
        is_correct: true,
      }),
    ).toThrow(AppError);
    expect(() =>
      assertNoForbiddenSecrets({
        refresh_token: 'secret-token',
      }),
    ).toThrow(AppError);

    await manager.closeAll();
  });

  test('8a. a late account open is discarded after newer switch requests, and same-account opens coalesce', async () => {
    const opened: { path: string; resolve: (db: SqliteDriver) => void }[] = [];
    const manager = new AccountDbManager({
      baseDir: 'late-open-test',
      openDriver: (filePath) => new Promise((resolve) => opened.push({ path: filePath, resolve })),
    });
    const makeDb = () => ({ close: jest.fn().mockResolvedValue(undefined) }) as unknown as SqliteDriver & { close: jest.Mock };
    const flushMicrotasks = async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    };

    const openA = manager.openAccountDb('account-a').catch(() => null);
    await flushMicrotasks();
    expect(opened).toHaveLength(1);
    const switchB = manager.switchAccount('account-b');
    const switchC = manager.switchAccount('account-c');

    const dbA = makeDb();
    opened[0]!.resolve(dbA);
    expect(await openA).toBeNull();
    expect(await switchB).toBeNull();
    await flushMicrotasks();
    expect(opened).toHaveLength(2);
    expect(opened[1]!.path).toContain('account-c');
    const dbC = makeDb();
    opened[1]!.resolve(dbC);

    expect(await switchC).toBe(dbC);
    expect(dbA.close).toHaveBeenCalledTimes(1);
    expect(dbC.close).not.toHaveBeenCalled();
    expect(manager.getActiveAccountId()).toBe('account-c');
    expect(manager.getActiveAccountDb()).toBe(dbC);
    await manager.closeAll();
    expect(dbC.close).toHaveBeenCalledTimes(1);

    const coalescedOpen = new AccountDbManager({
      baseDir: 'coalesced-open-test',
      openDriver: (filePath) => new Promise((resolve) => opened.push({ path: filePath, resolve })),
    });
    const openSameA = coalescedOpen.openAccountDb('account-a');
    const switchSameA = coalescedOpen.switchAccount('account-a');
    await flushMicrotasks();
    const sameDb = makeDb();
    const sameOpen = opened.find((entry) => entry.path.includes('coalesced-open-test'));
    expect(sameOpen).toBeDefined();
    sameOpen!.resolve(sameDb);
    expect(await openSameA).toBe(sameDb);
    expect(await switchSameA).toBe(sameDb);
    expect(coalescedOpen.getActiveAccountId()).toBe('account-a');
    await coalescedOpen.closeAll();
    expect(sameDb.close).toHaveBeenCalledTimes(1);

    const closingManager = new AccountDbManager({
      baseDir: 'close-during-open-test',
      openDriver: (filePath) => new Promise((resolve) => opened.push({ path: filePath, resolve })),
    });
    const lateOpen = closingManager.openAccountDb('account-a').catch(() => null);
    await flushMicrotasks();
    const closeAll = closingManager.closeAll();
    const lateDb = makeDb();
    const lateRequest = opened.find((entry) => entry.path.includes('close-during-open-test'));
    expect(lateRequest).toBeDefined();
    lateRequest!.resolve(lateDb);
    expect(await lateOpen).toBeNull();
    await closeAll;
    expect(lateDb.close).toHaveBeenCalledTimes(1);
    expect(closingManager.getActiveAccountId()).toBeNull();
  });

  test('8b. failed current account open clears its request so the same account can retry', async () => {
    let attempts = 0;
    const db = { close: jest.fn().mockResolvedValue(undefined) } as unknown as SqliteDriver & { close: jest.Mock };
    const manager = new AccountDbManager({
      baseDir: 'retry-open-test',
      openDriver: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('transient local open failure');
        return db;
      },
    });

    await expect(manager.openAccountDb('account-retry')).rejects.toThrow('transient local open failure');
    await expect(manager.openAccountDb('account-retry')).resolves.toBe(db);
    expect(attempts).toBe(2);
    expect(manager.getActiveAccountDb()).toBe(db);
    await manager.closeAll();
    expect(db.close).toHaveBeenCalledTimes(1);

    let rejectA!: (error: Error) => void;
    const dbB = { close: jest.fn().mockResolvedValue(undefined) } as unknown as SqliteDriver & { close: jest.Mock };
    const orderedManager = new AccountDbManager({
      baseDir: 'retry-generation-test',
      openDriver: (filePath) => filePath.includes('account-a')
        ? new Promise<SqliteDriver>((_resolve, reject) => { rejectA = reject; })
        : Promise.resolve(dbB),
    });
    const oldOpen = orderedManager.openAccountDb('account-a').catch((error: Error) => error);
    await Promise.resolve();
    await Promise.resolve();
    const newestSwitch = orderedManager.switchAccount('account-b');
    const oldFailure = new Error('late A failure');
    rejectA(oldFailure);
    expect(await oldOpen).toBe(oldFailure);
    expect(await newestSwitch).toBe(dbB);
    expect(orderedManager.getActiveAccountId()).toBe('account-b');
    await orderedManager.closeAll();
    expect(dbB.close).toHaveBeenCalledTimes(1);
  });

  test('9. handles note conflicts, monotonic completion/video, safe cache eviction (preserving outbox/drafts), and SQLITE_FULL error', async () => {
    // Conflict resolvers
    const noteConflict = resolveNoteConflict(
      {
        id: 'note-1',
        profileId: 'acc-1',
        lessonId: 'lesson-1',
        body: 'Local newer edit',
        revision: 2,
        deletedAt: null,
        createdAt: '2026-11-26T09:00:00.000Z',
        updatedAt: '2026-11-26T10:05:00.000Z',
      },
      {
        id: 'note-1',
        profileId: 'acc-1',
        lessonId: 'lesson-1',
        body: 'Server concurrent edit',
        revision: 2,
        deletedAt: null,
        createdAt: '2026-11-26T09:00:00.000Z',
        updatedAt: '2026-11-26T10:04:00.000Z',
      },
    );
    expect(noteConflict.kind).toBe('conflict_copy');
    expect(noteConflict.primary.body).toBe('Local newer edit');
    expect(noteConflict.conflictCopy?.body).toBe('Server concurrent edit');

    // Lesson completion is monotonic
    expect(resolveLessonCompletion('completed', 'in_progress')).toBe('completed');
    expect(resolveLessonCompletion('in_progress', 'completed')).toBe('completed');

    // Video checkpoint monotonic by revision, backward seek allowed on higher revision
    const videoWin = resolveVideoPosition(
      { lessonId: 'l1', positionSeconds: 15, revision: 5, updatedAt: '2026-11-26T10:05:00.000Z' },
      { lessonId: 'l1', positionSeconds: 120, revision: 4, updatedAt: '2026-11-26T10:04:00.000Z' },
    );
    expect(videoWin.positionSeconds).toBe(15);
    expect(videoWin.revision).toBe(5);

    // Safe cache eviction preserves durable outbox & drafts
    const dir = makeTempDir();
    const pub = await NodeSqliteDriver.open(path.join(dir, 'beun_public.db'));
    const acc = await NodeSqliteDriver.open(path.join(dir, 'beun_user_acc-evict.db'));
    await runMigrations(pub);
    await runMigrations(acc);

    const store = new LocalStore({ publicDb: pub, accountDb: acc, accountId: 'acc-evict' });
    const outbox = new SqliteOutboxRepository(acc);

    await store.saveQuizDraft({
      accountId: 'acc-evict',
      quizId: 'q-keep',
      quizVersion: 1,
      clientAttemptId: 'att-keep',
      state: 'DRAFT',
      answers: { q1: { type: 'single', selectedOptionId: 'o1' } },
      updatedAt: '2026-11-26T10:00:00.000Z',
    });
    await outbox.enqueue({
      operationId: 'op-keep',
      accountId: 'acc-evict',
      entityId: 'q-keep',
      kind: 'note_upsert',
      payload: { body: 'durable' },
      payloadHash: 'hash-keep',
      revision: 1,
    });
    await store.upsertDownloadMetadata({
      assetId: 'asset-old-1',
      lessonId: 'l-1',
      courseId: 'c-1',
      version: 1,
      checksum: 'abc',
      bytes: 1024,
      localUri: 'file:///old-1.mp4',
      status: 'cached',
      lastAccessedAt: '2026-11-01T00:00:00.000Z',
    });
    await store.upsertDownloadMetadata({
      assetId: 'asset-new-2',
      lessonId: 'l-2',
      courseId: 'c-1',
      version: 1,
      checksum: 'def',
      bytes: 2048,
      localUri: 'file:///new-2.mp4',
      status: 'cached',
      lastAccessedAt: '2026-11-26T10:00:00.000Z',
    });

    const evicted = await store.evictNonDurableCache({ maxDownloadEntriesToKeep: 1 });
    expect(evicted.evictedDownloads).toBe(1);
    expect((await store.listDownloadsMetadata()).map((d) => d.assetId)).toEqual(['asset-new-2']);
    expect(await store.loadQuizDraft('q-keep', 1)).not.toBeNull();
    expect((await outbox.getRecord('op-keep', 'acc-evict'))?.status).toBe('PENDING');

    // SQLITE_FULL error mapping boundary
    const fullErr = new Error('SQLITE_FULL: database or disk is full');
    const mapped = NodeSqliteDriver.mapError(fullErr);
    expect(mapped).toBeInstanceOf(AppError);
    expect(mapped.causeCode).toBe('SQLITE_FULL');
    expect(mapped.retryable).toBe(false);

    await acc.close();
    await pub.close();
  });
});
