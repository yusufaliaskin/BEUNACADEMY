import {
  ALLOWLISTED_OUTBOX_OPERATIONS,
  OfflineError,
  createDurableDraftStore,
  createMemorySqliteAdapter,
  createOfflineOutboxEngine,
  OFFLINE_SCHEMA_VERSION,
  runOfflineMigrations,
} from '../../src/lib/offline';

describe('OFF3 SQLite Core, Durable Drafts & Account-Scoped Outbox', () => {
  describe('Schema migrations & versioning', () => {
    it('migrates fresh database to OFFLINE_SCHEMA_VERSION idempotently', async () => {
      const adapter = createMemorySqliteAdapter();
      const first = await runOfflineMigrations(adapter);
      expect(first.fromVersion).toBe(0);
      expect(first.toVersion).toBe(OFFLINE_SCHEMA_VERSION);

      const second = await runOfflineMigrations(adapter);
      expect(second.fromVersion).toBe(OFFLINE_SCHEMA_VERSION);
      expect(second.toVersion).toBe(OFFLINE_SCHEMA_VERSION);
    });

    it('rejects unknown newer schema version without destroying data', async () => {
      const adapter = createMemorySqliteAdapter();
      await runOfflineMigrations(adapter);
      await adapter.execAsync(`PRAGMA user_version = ${OFFLINE_SCHEMA_VERSION + 5};`);

      await expect(runOfflineMigrations(adapter)).rejects.toThrow(OfflineError);
      await expect(runOfflineMigrations(adapter)).rejects.toMatchObject({
        code: 'OFFLINE_SCHEMA_UNSUPPORTED',
      });
    });
  });

  describe('Account-scoped durable drafts store', () => {
    it('persists and recovers all 7 draft types across simulated process restart', async () => {
      const adapter = createMemorySqliteAdapter();
      await runOfflineMigrations(adapter);
      const store1 = createDurableDraftStore(adapter);

      const types = [
        'quiz',
        'final',
        'instructor_course',
        'module',
        'lesson',
        'content_block',
        'quiz_builder',
      ] as const;

      for (const draftType of types) {
        await store1.saveDraft({
          accountId: 'acc-1',
          draftType,
          entityId: `ent-${draftType}`,
          schemaVersion: 1,
          expectedRevision: 3,
          payload: { title: `Draft ${draftType}`, blocks: [{ text: 'x'.repeat(2048) }] },
        });
      }

      // Simulate restart by creating a new store instance over the same persisted adapter
      const store2 = createDurableDraftStore(adapter);
      const list = await store2.listDrafts('acc-1');
      expect(list).toHaveLength(7);

      const loaded = await store2.loadDraft('acc-1', 'final', 'ent-final');
      expect(loaded.status).toBe('ok');
      if (loaded.status === 'ok') {
        expect(loaded.draft.expectedRevision).toBe(3);
        expect(loaded.draft.sizeBytes).toBeGreaterThan(2048);
        expect((loaded.draft.payload as { title: string }).title).toBe('Draft final');
      }
    });

    it('throws OFFLINE_WRITE_FAILED on disk-full / write failure and never reports saved', async () => {
      const adapter = createMemorySqliteAdapter();
      await runOfflineMigrations(adapter);
      adapter.setFailWrites(true);
      const store = createDurableDraftStore(adapter);

      await expect(
        store.saveDraft({
          accountId: 'acc-1',
          draftType: 'quiz',
          entityId: 'quiz-1',
          schemaVersion: 1,
          expectedRevision: 1,
          payload: { answers: { q1: 'a' } },
        }),
      ).rejects.toMatchObject({ code: 'OFFLINE_WRITE_FAILED' });

      adapter.setFailWrites(false);
      const loaded = await store.loadDraft('acc-1', 'quiz', 'quiz-1');
      expect(loaded.status).toBe('missing');
    });

    it('quarantines corrupt or unsupported-version draft instead of silently dropping unsaved input', async () => {
      const adapter = createMemorySqliteAdapter();
      await runOfflineMigrations(adapter);
      await adapter.runAsync(
        `INSERT INTO offline_drafts (account_id, draft_type, entity_id, schema_version, expected_revision, payload_json, size_bytes, updated_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['acc-1', 'lesson', 'les-99', 99, 2, '{bad-json', 9, 1000, 'active'],
      );

      const store = createDurableDraftStore(adapter);
      const loaded = await store.loadDraft('acc-1', 'lesson', 'les-99', 1);
      expect(loaded.status).toBe('quarantined');
      if (loaded.status === 'quarantined') {
        expect(loaded.rawPayload).toBe('{bad-json');
      }
      const quarantined = await adapter.getAllAsync<{ entity_id: string; raw_payload: string }>(
        'SELECT entity_id, raw_payload FROM offline_draft_quarantine WHERE account_id = ?',
        ['acc-1'],
      );
      expect(quarantined).toHaveLength(1);
      expect(quarantined[0]?.raw_payload).toBe('{bad-json');
    });

    it('isolates drafts on account switch without deleting previous account drafts', async () => {
      const adapter = createMemorySqliteAdapter();
      await runOfflineMigrations(adapter);
      const store = createDurableDraftStore(adapter);

      await store.saveDraft({
        accountId: 'acc-A',
        draftType: 'instructor_course',
        entityId: 'course-1',
        schemaVersion: 1,
        expectedRevision: 5,
        payload: { title: 'Account A Secret Draft' },
      });

      // Account B logs in: cannot see Account A's drafts
      expect(await store.listDrafts('acc-B')).toHaveLength(0);
      expect((await store.loadDraft('acc-B', 'instructor_course', 'course-1')).status).toBe('missing');

      // Account A logs back in: draft is still intact
      const recovered = await store.loadDraft('acc-A', 'instructor_course', 'course-1');
      expect(recovered.status).toBe('ok');
      if (recovered.status === 'ok') {
        expect((recovered.draft.payload as { title: string }).title).toBe('Account A Secret Draft');
      }
    });
  });

  describe('Account-scoped durable offline outbox engine', () => {
    it('enforces strict allowlist and rejects online-only operations with OFFLINE_OPERATION_FORBIDDEN', async () => {
      const adapter = createMemorySqliteAdapter();
      await runOfflineMigrations(adapter);
      const outbox = createOfflineOutboxEngine(adapter);

      expect(ALLOWLISTED_OUTBOX_OPERATIONS).toEqual([
        'enroll_in_course_v2',
        'save_video_position_v2',
        'set_bookmark_v2',
        'api_save_learning_note_v2',
        'api_delete_learning_note_v2',
      ]);

      for (const forbidden of [
        'api_quiz_submit',
        'api_final_submit',
        'admin_create_instructor_invitation',
        'api_publish_course_revision',
        'login',
      ]) {
        await expect(
          outbox.enqueue({
            accountId: 'acc-1',
            operationType: forbidden as never,
            entityKey: 'ent-1',
            payload: {},
          }),
        ).rejects.toMatchObject({ code: 'OFFLINE_OPERATION_FORBIDDEN' });
      }
    });

    it('claims atomically, enforces per-entity FIFO ordering, and recovers expired leases after crash', async () => {
      const adapter = createMemorySqliteAdapter();
      await runOfflineMigrations(adapter);
      const outbox = createOfflineOutboxEngine(adapter);

      const op1 = await outbox.enqueue({
        accountId: 'acc-1',
        operationType: 'api_save_learning_note_v2',
        entityKey: 'note:les-1',
        payload: { body: 'v1' },
        expectedRevision: 0,
        nowMs: 1000,
      });
      const op2 = await outbox.enqueue({
        accountId: 'acc-1',
        operationType: 'api_save_learning_note_v2',
        entityKey: 'note:les-1',
        payload: { body: 'v2' },
        expectedRevision: 1,
        nowMs: 1001,
      });

      // First claim gets op1
      const c1 = await outbox.claimNext('acc-1', 2000, 5000);
      expect(c1?.operationId).toBe(op1.operationId);
      expect(c1?.state).toBe('syncing');

      // While op1 is syncing, op2 for the SAME entityKey MUST NOT be claimed (FIFO)
      const c2Blocked = await outbox.claimNext('acc-1', 2500, 5000);
      expect(c2Blocked).toBeNull();

      // After lease expires (crash recovery at 8000 > 2000+5000), op1 is reclaimed with same operationId
      const c1Recovered = await outbox.claimNext('acc-1', 8000, 5000);
      expect(c1Recovered?.operationId).toBe(op1.operationId);
      expect(c1Recovered?.claimLeaseId).not.toBe(c1?.claimLeaseId);

      // Confirm op1 -> now op2 becomes claimable
      await outbox.markConfirmed('acc-1', op1.operationId, c1Recovered!.claimLeaseId!, { revision: 1 });
      const c2 = await outbox.claimNext('acc-1', 8100, 5000);
      expect(c2?.operationId).toBe(op2.operationId);
    });

    it('handles 55P03 retry backoff, 40001 terminal conflict, 23505 terminal failed, and unknown_outcome replay', async () => {
      const adapter = createMemorySqliteAdapter();
      await runOfflineMigrations(adapter);
      const outbox = createOfflineOutboxEngine(adapter);

      // 1) 55P03 lock busy -> retryable with exponential backoff
      const opRetry = await outbox.enqueue({
        accountId: 'acc-1',
        operationType: 'save_video_position_v2',
        entityKey: 'video:les-1',
        payload: { positionSec: 42 },
        nowMs: 1000,
      });
      const claimR = await outbox.claimNext('acc-1', 1000, 5000);
      const updatedR = await outbox.markRetryable(
        'acc-1',
        opRetry.operationId,
        claimR!.claimLeaseId!,
        '55P03',
        'lock_not_available',
        1000,
        0,
      );
      expect(updatedR.state).toBe('queued');
      expect(updatedR.attemptCount).toBe(1);
      expect(updatedR.nextRetryAt).toBeGreaterThan(1000);
      expect(await outbox.claimNext('acc-1', 1050, 5000)).toBeNull();

      // 2) 40001 CAS -> terminal conflict (never silent overwrite)
      const opCas = await outbox.enqueue({
        accountId: 'acc-1',
        operationType: 'api_save_learning_note_v2',
        entityKey: 'note:les-2',
        payload: { body: 'stale' },
        expectedRevision: 1,
        nowMs: 1500,
      });
      const claimCas = await outbox.claimNext('acc-1', 1500, 5000);
      const conf = await outbox.markConflict(
        'acc-1',
        opCas.operationId,
        claimCas!.claimLeaseId!,
        { serverRevision: 3 },
        'stale_note_revision',
      );
      expect(conf.state).toBe('conflict');
      expect(conf.conflictJson).toContain('serverRevision');

      // 3) 23505 payload conflict -> terminal failed
      const opDup = await outbox.enqueue({
        accountId: 'acc-1',
        operationType: 'set_bookmark_v2',
        entityKey: 'bm:c-1',
        payload: { bookmarked: true },
        nowMs: 1600,
      });
      const claimDup = await outbox.claimNext('acc-1', 1600, 5000);
      const failed = await outbox.markFailed(
        'acc-1',
        opDup.operationId,
        claimDup!.claimLeaseId!,
        '23505',
        'operation_payload_conflict',
      );
      expect(failed.state).toBe('failed');

      // 4) unknown_outcome preserves operation_id for idempotent replay
      const opAmb = await outbox.enqueue({
        accountId: 'acc-1',
        operationType: 'enroll_in_course_v2',
        entityKey: 'enroll:c-2',
        payload: { courseId: 'c-2' },
        nowMs: 1700,
      });
      const claimAmb = await outbox.claimNext('acc-1', 1700, 5000);
      const unk = await outbox.markUnknownOutcome(
        'acc-1',
        opAmb.operationId,
        claimAmb!.claimLeaseId!,
        'NETWORK_TIMEOUT',
        'lost response',
      );
      expect(unk.state).toBe('unknown_outcome');
      expect(unk.operationId).toBe(opAmb.operationId);

      const requeued = await outbox.requeueUnknownForReplay('acc-1', opAmb.operationId, 1800);
      expect(requeued.state).toBe('queued');
      expect(requeued.operationId).toBe(opAmb.operationId);
    });

    it('enforces strict account-switch fence so active account B never claims account A ops', async () => {
      const adapter = createMemorySqliteAdapter();
      await runOfflineMigrations(adapter);
      const outbox = createOfflineOutboxEngine(adapter);

      const opA = await outbox.enqueue({
        accountId: 'acc-A',
        operationType: 'set_bookmark_v2',
        entityKey: 'bm:c-1',
        payload: { bookmarked: true },
        nowMs: 1000,
      });

      // Active account B tries to claim: gets nothing, acc-A op stays frozen
      expect(await outbox.claimNext('acc-B', 2000, 5000)).toBeNull();
      expect(await outbox.listByAccount('acc-B')).toHaveLength(0);

      // Account A logs back in: claims its frozen op
      const claimedA = await outbox.claimNext('acc-A', 3000, 5000);
      expect(claimedA?.operationId).toBe(opA.operationId);
    });
  });
});
