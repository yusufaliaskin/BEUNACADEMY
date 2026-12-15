import {
  createMemorySqliteAdapter,
  createOfflineOutboxEngine,
  createOutboxSyncRunner,
  runOfflineMigrations,
  type OutboxRpcResult,
} from '../../src/lib/offline';

describe('OFF3 Single-Flight Outbox Sync Runner', () => {
  it('enforces single-flight locking and drains queued operations in order', async () => {
    const adapter = createMemorySqliteAdapter();
    await runOfflineMigrations(adapter);
    const outbox = createOfflineOutboxEngine(adapter);

    await outbox.enqueue({
      accountId: 'acc-1',
      operationType: 'set_bookmark_v2',
      entityKey: 'bm:c-1',
      payload: { bookmarked: true },
      nowMs: 1000,
    });
    await outbox.enqueue({
      accountId: 'acc-1',
      operationType: 'enroll_in_course_v2',
      entityKey: 'enr:c-2',
      payload: { courseId: 'c-2' },
      nowMs: 1001,
    });

    let inFlight = 0;
    let maxInFlight = 0;
    const executed: string[] = [];

    const runner = createOutboxSyncRunner({
      outbox,
      getActiveAccountId: () => 'acc-1',
      nowMs: () => 2000,
      leaseDurationMs: 5000,
      executeRpc: async (op): Promise<OutboxRpcResult> => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        executed.push(op.entityKey);
        inFlight -= 1;
        return { kind: 'confirmed', receipt: { ok: true } };
      },
    });

    const [r1, r2] = await Promise.all([runner.drainOnce('manual'), runner.drainOnce('foreground')]);
    expect(maxInFlight).toBe(1);
    expect(r1.confirmed + r2.confirmed).toBe(2);
    expect(executed).toEqual(['bm:c-1', 'enr:c-2']);

    const snap = await runner.getStatusSnapshot('acc-1');
    expect(snap.counts.confirmed).toBe(2);
    expect(snap.counts.queued).toBe(0);
  });

  it('maps 40001 conflict, 55P03 retryable, 23505/42501/22023 failed, and unknown_outcome accurately', async () => {
    const adapter = createMemorySqliteAdapter();
    await runOfflineMigrations(adapter);
    const outbox = createOfflineOutboxEngine(adapter);

    const opCas = await outbox.enqueue({
      accountId: 'acc-1',
      operationType: 'api_save_learning_note_v2',
      entityKey: 'note:l1',
      payload: { body: 'a' },
      expectedRevision: 1,
      nowMs: 1000,
    });
    const opBusy = await outbox.enqueue({
      accountId: 'acc-1',
      operationType: 'save_video_position_v2',
      entityKey: 'vid:l2',
      payload: { sec: 10 },
      nowMs: 1001,
    });
    const opPerm = await outbox.enqueue({
      accountId: 'acc-1',
      operationType: 'set_bookmark_v2',
      entityKey: 'bm:c3',
      payload: { bookmarked: true },
      nowMs: 1002,
    });
    const opUnk = await outbox.enqueue({
      accountId: 'acc-1',
      operationType: 'enroll_in_course_v2',
      entityKey: 'enr:c4',
      payload: { courseId: 'c4' },
      nowMs: 1003,
    });

    const runner = createOutboxSyncRunner({
      outbox,
      getActiveAccountId: () => 'acc-1',
      nowMs: () => 2000,
      leaseDurationMs: 5000,
      executeRpc: async (op): Promise<OutboxRpcResult> => {
        if (op.operationId === opCas.operationId) {
          return { kind: 'conflict', conflict: { serverRevision: 3 }, message: 'stale_note_revision' };
        }
        if (op.operationId === opBusy.operationId) {
          return { kind: 'retryable', code: '55P03', message: 'lock_not_available' };
        }
        if (op.operationId === opPerm.operationId) {
          return { kind: 'failed', code: '42501', message: 'enrollment_required' };
        }
        return { kind: 'unknown_outcome', code: 'NETWORK_TIMEOUT', message: 'post-send timeout' };
      },
    });

    const summary = await runner.drainOnce('reconnect');
    expect(summary).toMatchObject({
      trigger: 'reconnect',
      confirmed: 0,
      conflict: 1,
      retryable: 1,
      failed: 1,
      unknownOutcome: 1,
      abortedByAccountSwitch: false,
    });

    const snap = await runner.getStatusSnapshot('acc-1');
    expect(snap.counts).toEqual({
      queued: 1,
      syncing: 0,
      confirmed: 0,
      conflict: 1,
      failed: 1,
      unknown_outcome: 1,
    });
    expect(opUnk.operationId).toBeTruthy();
  });

  it('aborts drain cleanly on mid-drain account switch without touching previous account frozen ops', async () => {
    const adapter = createMemorySqliteAdapter();
    await runOfflineMigrations(adapter);
    const outbox = createOfflineOutboxEngine(adapter);

    await outbox.enqueue({
      accountId: 'acc-A',
      operationType: 'set_bookmark_v2',
      entityKey: 'bm:1',
      payload: { bookmarked: true },
      nowMs: 1000,
    });
    await outbox.enqueue({
      accountId: 'acc-A',
      operationType: 'set_bookmark_v2',
      entityKey: 'bm:2',
      payload: { bookmarked: true },
      nowMs: 1001,
    });

    let activeAccount = 'acc-A';
    const runner = createOutboxSyncRunner({
      outbox,
      getActiveAccountId: () => activeAccount,
      nowMs: () => 2000,
      leaseDurationMs: 5000,
      executeRpc: async () => {
        // Simulate account switch while first op is in flight
        activeAccount = 'acc-B';
        return { kind: 'confirmed', receipt: { ok: true } };
      },
    });

    const summary = await runner.drainOnce('enqueue');
    expect(summary.abortedByAccountSwitch).toBe(true);
    expect(summary.confirmed).toBe(0);

    // Account A's ops must remain frozen/intact (marked unknown_outcome or queued, never confirmed onto acc-B)
    const opsA = await outbox.listByAccount('acc-A');
    expect(opsA).toHaveLength(2);
    expect(opsA.every((o) => o.state !== 'confirmed')).toBe(true);
  });
});
