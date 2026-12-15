import { createMemorySqliteAdapter } from '@/lib/offline';
import {
  createOfflineSyncRuntime,
  createSupabaseOutboxRpcExecutor,
  migrateLegacyAssessmentDraftToSqlite,
} from '@/features/offline/data/offlineSyncService';
import type { OutboxRecord } from '@/lib/offline';

function makeOp(overrides: Partial<OutboxRecord>): OutboxRecord {
  return {
    operationId: 'op-1',
    accountId: 'user-1',
    operationType: 'api_save_learning_note_v2',
    entityKey: 'lesson-1',
    payloadJson: JSON.stringify({ lessonId: 'lesson-1', courseId: 'c1', body: 'Hello' }),
    expectedRevision: 1,
    createdAt: 1000,
    attemptCount: 0,
    nextRetryAt: 0,
    state: 'syncing',
    claimLeaseId: 'lease-1',
    leaseExpiresAt: 31000,
    lastErrorCode: null,
    lastErrorMessage: null,
    conflictJson: null,
    receiptJson: null,
    ...overrides,
  };
}

test('routes allowlisted operations and maps SQLSTATEs accurately', async () => {
  const rpc = jest.fn();
  const executor = createSupabaseOutboxRpcExecutor(() => ({ ok: true, data: { rpc } as never }));

  rpc.mockResolvedValueOnce({ data: { id: 'n1', revision: 2 }, error: null });
  const okRes = await executor(makeOp({}));
  expect(okRes.kind).toBe('confirmed');
  expect(rpc).toHaveBeenCalledWith('api_save_learning_note_v2', {
    p_lesson_id: 'lesson-1',
    p_body: 'Hello',
    p_expected_revision: 1,
    p_operation_id: 'op-1',
    p_course_id: 'c1',
  });

  rpc.mockResolvedValueOnce({ data: null, error: { code: '40001', message: 'stale_note_revision' } });
  expect((await executor(makeOp({}))).kind).toBe('conflict');

  rpc.mockResolvedValueOnce({ data: null, error: { code: '55P03', message: 'lock_not_available' } });
  expect((await executor(makeOp({}))).kind).toBe('retryable');

  rpc.mockResolvedValueOnce({ data: null, error: { code: '23505', message: 'operation_payload_conflict' } });
  expect((await executor(makeOp({}))).kind).toBe('failed');

  rpc.mockRejectedValueOnce(new Error('Request timed out'));
  expect((await executor(makeOp({}))).kind).toBe('unknown_outcome');
});

test('hard-rejects non-allowlisted operations without calling rpc', async () => {
  const rpc = jest.fn();
  const executor = createSupabaseOutboxRpcExecutor(() => ({ ok: true, data: { rpc } as never }));
  const res = await executor(makeOp({ operationType: 'api_final_submit' as never }));
  expect(res).toMatchObject({ kind: 'failed', code: 'OFFLINE_OPERATION_FORBIDDEN' });
  expect(rpc).not.toHaveBeenCalled();
});

test('runtime integrates memory adapter + syncRunner + migrateLegacyAssessmentDraftToSqlite', async () => {
  const rpc = jest.fn().mockResolvedValue({ data: { deleted: true, revision: 2 }, error: null });
  const runtime = await createOfflineSyncRuntime({
    adapter: createMemorySqliteAdapter(),
    getClient: () => ({ ok: true, data: { rpc } as never }),
    getActiveAccountId: () => 'user-1',
  });

  await runtime.outbox.enqueue({
    operationId: 'op-del-1',
    accountId: 'user-1',
    operationType: 'api_delete_learning_note_v2',
    entityKey: 'lesson-1',
    payload: { lessonId: 'lesson-1' },
    expectedRevision: 1,
  });
  const summary = await runtime.syncRunner.drainOnce('enqueue');
  expect(summary.confirmed).toBe(1);

  const removeLegacyKey = jest.fn().mockResolvedValue(undefined);
  const migrated = await migrateLegacyAssessmentDraftToSqlite({
    draftStore: runtime.draftStore,
    accountId: 'user-1',
    draftType: 'quiz',
    entityId: 'quiz-1:v1',
    readLegacyJson: async () => ({ clientAttemptId: 'att-1', answers: { q1: 'a' } }),
    removeLegacyKey,
  });
  expect(migrated).toBe(true);
  expect(removeLegacyKey).toHaveBeenCalledTimes(1);
  const loaded = await runtime.draftStore.loadDraft('user-1', 'quiz', 'quiz-1:v1');
  expect(loaded.status).toBe('ok');
});
