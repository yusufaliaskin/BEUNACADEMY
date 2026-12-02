import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { NodeSqliteDriver, runMigrations } from '@/storage';
import { SqliteOutboxRepository } from '@/sync';
import { LessonCompletionIntentStore } from '@/storage/sqlite/lessonCompletionIntent';
import { ok } from '@/contracts/errors';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';

test('persists one account-scoped completion intent across restart and reuses its operation ID', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-completion-')); const file = path.join(dir, 'a.db');
  let db = await NodeSqliteDriver.open(file);
  try {
    await runMigrations(db); let store = new LessonCompletionIntentStore(db, new SqliteOutboxRepository(db));
    const first = await store.enqueue('a', 'lesson', 'operation-a');
    const again = await store.enqueue('a', 'lesson', 'operation-b');
    expect(first.operationId).toBe('operation-a'); expect(again.operationId).toBe('operation-a');
    expect(await store.get('b', 'lesson')).toBeNull();
    await db.close(); db = await NodeSqliteDriver.open(file); store = new LessonCompletionIntentStore(db, new SqliteOutboxRepository(db));
    expect((await store.get('a', 'lesson'))?.status).toBe('PENDING');
    expect((await store.get('a', 'lesson'))?.operationId).toBe('operation-a');
    const concurrent = await Promise.all([store.enqueue('a', 'other-lesson', 'op-x'), store.enqueue('a', 'other-lesson', 'op-y')]);
    expect(concurrent[0]?.operationId).toBe(concurrent[1]?.operationId);
    await db.run("UPDATE outbox SET status = 'TERMINAL', last_error_code = 'FORBIDDEN' WHERE operation_id = ?", ['operation-a']);
    expect((await store.get('a', 'lesson'))?.status).toBe('TERMINAL');
  } finally { await db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('network failure persists pending, subsequent tap does not send a second RPC, replay uses original ID', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-completion-repo-')); const file = path.join(dir, 'a.db');
  const db = await NodeSqliteDriver.open(file);
  try {
    await runMigrations(db); const store = new LessonCompletionIntentStore(db, new SqliteOutboxRepository(db));
    let online = false;
    const rpc = jest.fn(async () => online ? { data: { courseProgress: {}, xpAwarded: 0, courseXpAwarded: 0, alreadyCompleted: false, currentStreak: 0 }, error: null } : { data: null, error: { message: 'Network request failed' } });
    const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } }, error: null }) }, rpc };
    const scope = new AccountScopeManager(); scope.transitionAccount('a');
    const cacheEngine = { getCached: async () => ({ data: { course: { id: 'course' }, lesson: { id: 'lesson', type: 'reading', completionRule: 'view' }, enrollment: { profileId: 'a', courseId: 'course' } } }) };
    const repo = new SupabaseLearningRepository({ client: client as never, accountScope: scope, cacheEngine: cacheEngine as never, completionIntent: { get: async (a, l) => ok(await store.get(a, l)), enqueue: async (a, l, op) => ok(await store.enqueue(a, l, op)) } });
    const missingContext = await repo.completeLesson({ lessonId: 'lesson', operationId: 'no-context' });
    expect(missingContext.ok).toBe(false); if (!missingContext.ok) expect(missingContext.error.code).toBe('NETWORK');
    expect(await store.get('a', 'lesson')).toBeNull();
    const unenrolled = await repo.completeLesson({ lessonId: 'lesson', courseId: 'wrong-course', operationId: 'no-access' });
    expect(unenrolled.ok).toBe(false); if (!unenrolled.ok) expect(unenrolled.error.code).toBe('NETWORK');
    expect(await store.get('a', 'lesson')).toBeNull();
    const first = await repo.completeLesson({ lessonId: 'lesson', courseId: 'course', operationId: 'op1' });
    expect(first.ok).toBe(false); if (!first.ok) expect(first.error.code).toBe('PENDING');
    const second = await repo.completeLesson({ lessonId: 'lesson', operationId: 'op2' });
    expect(second.ok).toBe(false); expect(rpc).toHaveBeenCalledTimes(3);
    const saved = await store.get('a', 'lesson'); expect(saved?.operationId).toBe('op1');
    online = true; const replay = await repo.completeLesson({ lessonId: 'lesson', operationId: saved!.operationId, replay: true });
    expect(replay.ok).toBe(true); expect(rpc).toHaveBeenLastCalledWith('complete_lesson_v2', { p_lesson_id: 'lesson', p_operation_id: 'op1' });
    await db.run("UPDATE outbox SET status = 'TERMINAL', last_error_code = 'FORBIDDEN' WHERE operation_id = ?", ['op1']);
    online = false;
    const offlineRetry = await repo.completeLesson({ lessonId: 'lesson', courseId: 'course', operationId: 'op3' });
    expect(offlineRetry.ok).toBe(false); if (!offlineRetry.ok) expect(offlineRetry.error.code).toBe('NETWORK');
    expect((await store.get('a', 'lesson'))?.operationId).toBe('op1');
    online = true;
    const onlineRetry = await repo.completeLesson({ lessonId: 'lesson', courseId: 'course', operationId: 'op4' });
    expect(onlineRetry.ok).toBe(true);
    expect(rpc).toHaveBeenLastCalledWith('complete_lesson_v2', { p_lesson_id: 'lesson', p_operation_id: 'op4' });
  } finally { await db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
