import {
  ALLOWLISTED_OUTBOX_OPERATIONS,
  OfflineError,
  type EnqueueOutboxInput,
  type OutboxOperationType,
  type OutboxRecord,
  type OutboxState,
  type SqliteAdapter,
} from './types';

interface RawOutboxRow {
  operation_id: string;
  account_id: string;
  operation_type: OutboxOperationType;
  entity_key: string;
  payload_json: string;
  expected_revision: number | null;
  created_at: number;
  attempt_count: number;
  next_retry_at: number;
  state: OutboxState;
  claim_lease_id: string | null;
  lease_expires_at: number | null;
  last_error_code: string | null;
  last_error_message: string | null;
  conflict_json: string | null;
  receipt_json: string | null;
}

const ALLOWLIST_SET = new Set<string>(ALLOWLISTED_OUTBOX_OPERATIONS);
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 300_000;

function generateUuid(): string {
  const g = globalThis as unknown as { crypto?: { randomUUID?: () => string } };
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function mapRow(row: RawOutboxRow): OutboxRecord {
  return {
    operationId: row.operation_id,
    accountId: row.account_id,
    operationType: row.operation_type,
    entityKey: row.entity_key,
    payloadJson: row.payload_json,
    expectedRevision: row.expected_revision,
    createdAt: row.created_at,
    attemptCount: row.attempt_count,
    nextRetryAt: row.next_retry_at,
    state: row.state,
    claimLeaseId: row.claim_lease_id,
    leaseExpiresAt: row.lease_expires_at,
    lastErrorCode: row.last_error_code,
    lastErrorMessage: row.last_error_message,
    conflictJson: row.conflict_json,
    receiptJson: row.receipt_json,
  };
}

export interface OfflineOutboxEngine {
  enqueue(input: EnqueueOutboxInput): Promise<OutboxRecord>;
  claimNext(activeAccountId: string, nowMs: number, leaseDurationMs: number): Promise<OutboxRecord | null>;
  markConfirmed(
    accountId: string,
    operationId: string,
    leaseId: string,
    receipt: unknown,
  ): Promise<OutboxRecord>;
  markConflict(
    accountId: string,
    operationId: string,
    leaseId: string,
    conflict: unknown,
    errorMessage: string,
  ): Promise<OutboxRecord>;
  markRetryable(
    accountId: string,
    operationId: string,
    leaseId: string,
    errorCode: string,
    errorMessage: string,
    nowMs: number,
    jitterMs?: number,
  ): Promise<OutboxRecord>;
  markFailed(
    accountId: string,
    operationId: string,
    leaseId: string,
    errorCode: string,
    errorMessage: string,
  ): Promise<OutboxRecord>;
  markUnknownOutcome(
    accountId: string,
    operationId: string,
    leaseId: string,
    errorCode: string,
    errorMessage: string,
  ): Promise<OutboxRecord>;
  requeueUnknownForReplay(accountId: string, operationId: string, nowMs: number): Promise<OutboxRecord>;
  listByAccount(accountId: string): Promise<readonly OutboxRecord[]>;
}

export function createOfflineOutboxEngine(adapter: SqliteAdapter): OfflineOutboxEngine {
  const requireLeasedRow = async (
    accountId: string,
    operationId: string,
    leaseId: string,
  ): Promise<RawOutboxRow> => {
    const row = await adapter.getFirstAsync<RawOutboxRow>(
      'SELECT * FROM offline_outbox WHERE operation_id = ? AND account_id = ?',
      [operationId, accountId],
    );
    if (!row) {
      throw new OfflineError('OFFLINE_ACCOUNT_MISMATCH', `Operation ${operationId} not found for account`);
    }
    if (row.state !== 'syncing' || row.claim_lease_id !== leaseId) {
      throw new OfflineError('OFFLINE_LEASE_MISMATCH', `Operation ${operationId} lease mismatch`);
    }
    return row;
  };

  return {
    async enqueue(input: EnqueueOutboxInput): Promise<OutboxRecord> {
      if (!ALLOWLIST_SET.has(input.operationType)) {
        throw new OfflineError(
          'OFFLINE_OPERATION_FORBIDDEN',
          `Operation ${input.operationType} is online-only and forbidden in offline outbox`,
        );
      }
      const operationId = input.operationId ?? generateUuid();
      const nowMs = input.nowMs ?? Date.now();
      const payloadJson = JSON.stringify(input.payload);
      const expectedRevision = input.expectedRevision ?? null;

      try {
        await adapter.withTransactionAsync(async () => {
          await adapter.runAsync(
            `INSERT INTO offline_outbox
             (operation_id, account_id, operation_type, entity_key, payload_json, expected_revision, created_at, attempt_count, next_retry_at, state, claim_lease_id, lease_expires_at, last_error_code, last_error_message, conflict_json, receipt_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              operationId,
              input.accountId,
              input.operationType,
              input.entityKey,
              payloadJson,
              expectedRevision,
              nowMs,
              0,
              nowMs,
              'queued',
              null,
              null,
              null,
              null,
              null,
              null,
            ],
          );
        });
      } catch (err) {
        if (err instanceof OfflineError) throw err;
        throw new OfflineError('OFFLINE_WRITE_FAILED', 'Failed to enqueue offline operation', err);
      }

      return {
        operationId,
        accountId: input.accountId,
        operationType: input.operationType,
        entityKey: input.entityKey,
        payloadJson,
        expectedRevision,
        createdAt: nowMs,
        attemptCount: 0,
        nextRetryAt: nowMs,
        state: 'queued',
        claimLeaseId: null,
        leaseExpiresAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        conflictJson: null,
        receiptJson: null,
      };
    },

    async claimNext(
      activeAccountId: string,
      nowMs: number,
      leaseDurationMs: number,
    ): Promise<OutboxRecord | null> {
      return adapter.withTransactionAsync(async () => {
        // Recover expired leases for the active account only
        await adapter.runAsync(
          `UPDATE offline_outbox
           SET state = 'queued', claim_lease_id = NULL, lease_expires_at = NULL
           WHERE account_id = ? AND state = 'syncing' AND lease_expires_at <= ?`,
          [activeAccountId, nowMs],
        );

        const activeEntitiesRows = await adapter.getAllAsync<{ entity_key: string }>(
          `SELECT entity_key FROM offline_outbox
           WHERE account_id = ? AND state IN ('syncing', 'unknown_outcome')`,
          [activeAccountId],
        );
        const blockedEntities = new Set(activeEntitiesRows.map((r) => r.entity_key));

        const candidates = await adapter.getAllAsync<RawOutboxRow>(
          `SELECT * FROM offline_outbox
           WHERE account_id = ? AND state = 'queued' AND next_retry_at <= ?
           ORDER BY created_at ASC`,
          [activeAccountId, nowMs],
        );

        // Enforce per-entity FIFO: even if an older op for the same entity has next_retry_at > nowMs,
        // a newer op for that same entity must wait behind it.
        const allQueuedForAccount = await adapter.getAllAsync<{ operation_id: string; entity_key: string; created_at: number }>(
          `SELECT operation_id, entity_key, created_at FROM offline_outbox
           WHERE account_id = ? AND state = 'queued'
           ORDER BY created_at ASC`,
          [activeAccountId],
        );
        const headByEntity = new Map<string, string>();
        for (const q of allQueuedForAccount) {
          if (!headByEntity.has(q.entity_key)) {
            headByEntity.set(q.entity_key, q.operation_id);
          }
        }

        const chosen = candidates.find(
          (c) => !blockedEntities.has(c.entity_key) && headByEntity.get(c.entity_key) === c.operation_id,
        );
        if (!chosen) return null;

        const leaseId = generateUuid();
        const leaseExpiresAt = nowMs + leaseDurationMs;

        await adapter.runAsync(
          `UPDATE offline_outbox
           SET state = 'syncing', claim_lease_id = ?, lease_expires_at = ?
           WHERE operation_id = ? AND account_id = ?`,
          [leaseId, leaseExpiresAt, chosen.operation_id, activeAccountId],
        );

        const updated = await adapter.getFirstAsync<RawOutboxRow>(
          'SELECT * FROM offline_outbox WHERE operation_id = ?',
          [chosen.operation_id],
        );
        return updated ? mapRow(updated) : null;
      });
    },

    async markConfirmed(
      accountId: string,
      operationId: string,
      leaseId: string,
      receipt: unknown,
    ): Promise<OutboxRecord> {
      return adapter.withTransactionAsync(async () => {
        await requireLeasedRow(accountId, operationId, leaseId);
        const receiptJson = JSON.stringify(receipt);
        await adapter.runAsync(
          `UPDATE offline_outbox
           SET state = 'confirmed', claim_lease_id = NULL, lease_expires_at = NULL, receipt_json = ?
           WHERE operation_id = ? AND account_id = ?`,
          [receiptJson, operationId, accountId],
        );
        const row = await adapter.getFirstAsync<RawOutboxRow>(
          'SELECT * FROM offline_outbox WHERE operation_id = ?',
          [operationId],
        );
        return mapRow(row!);
      });
    },

    async markConflict(
      accountId: string,
      operationId: string,
      leaseId: string,
      conflict: unknown,
      errorMessage: string,
    ): Promise<OutboxRecord> {
      return adapter.withTransactionAsync(async () => {
        await requireLeasedRow(accountId, operationId, leaseId);
        const conflictJson = JSON.stringify(conflict);
        await adapter.runAsync(
          `UPDATE offline_outbox
           SET state = 'conflict', claim_lease_id = NULL, lease_expires_at = NULL, last_error_code = ?, last_error_message = ?, conflict_json = ?
           WHERE operation_id = ? AND account_id = ?`,
          ['40001', errorMessage, conflictJson, operationId, accountId],
        );
        const row = await adapter.getFirstAsync<RawOutboxRow>(
          'SELECT * FROM offline_outbox WHERE operation_id = ?',
          [operationId],
        );
        return mapRow(row!);
      });
    },

    async markRetryable(
      accountId: string,
      operationId: string,
      leaseId: string,
      errorCode: string,
      errorMessage: string,
      nowMs: number,
      jitterMs = Math.floor(Math.random() * 250),
    ): Promise<OutboxRecord> {
      return adapter.withTransactionAsync(async () => {
        const current = await requireLeasedRow(accountId, operationId, leaseId);
        const nextAttempts = current.attempt_count + 1;
        const backoff = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, nextAttempts - 1));
        const nextRetryAt = nowMs + backoff + Math.max(0, jitterMs);
        await adapter.runAsync(
          `UPDATE offline_outbox
           SET state = 'queued', attempt_count = ?, next_retry_at = ?, claim_lease_id = NULL, lease_expires_at = NULL, last_error_code = ?, last_error_message = ?
           WHERE operation_id = ? AND account_id = ?`,
          [nextAttempts, nextRetryAt, errorCode, errorMessage, operationId, accountId],
        );
        const row = await adapter.getFirstAsync<RawOutboxRow>(
          'SELECT * FROM offline_outbox WHERE operation_id = ?',
          [operationId],
        );
        return mapRow(row!);
      });
    },

    async markFailed(
      accountId: string,
      operationId: string,
      leaseId: string,
      errorCode: string,
      errorMessage: string,
    ): Promise<OutboxRecord> {
      return adapter.withTransactionAsync(async () => {
        await requireLeasedRow(accountId, operationId, leaseId);
        await adapter.runAsync(
          `UPDATE offline_outbox
           SET state = 'failed', claim_lease_id = NULL, lease_expires_at = NULL, last_error_code = ?, last_error_message = ?
           WHERE operation_id = ? AND account_id = ?`,
          [errorCode, errorMessage, operationId, accountId],
        );
        const row = await adapter.getFirstAsync<RawOutboxRow>(
          'SELECT * FROM offline_outbox WHERE operation_id = ?',
          [operationId],
        );
        return mapRow(row!);
      });
    },

    async markUnknownOutcome(
      accountId: string,
      operationId: string,
      leaseId: string,
      errorCode: string,
      errorMessage: string,
    ): Promise<OutboxRecord> {
      return adapter.withTransactionAsync(async () => {
        await requireLeasedRow(accountId, operationId, leaseId);
        await adapter.runAsync(
          `UPDATE offline_outbox
           SET state = 'unknown_outcome', claim_lease_id = NULL, lease_expires_at = NULL, last_error_code = ?, last_error_message = ?
           WHERE operation_id = ? AND account_id = ?`,
          [errorCode, errorMessage, operationId, accountId],
        );
        const row = await adapter.getFirstAsync<RawOutboxRow>(
          'SELECT * FROM offline_outbox WHERE operation_id = ?',
          [operationId],
        );
        return mapRow(row!);
      });
    },

    async requeueUnknownForReplay(
      accountId: string,
      operationId: string,
      nowMs: number,
    ): Promise<OutboxRecord> {
      return adapter.withTransactionAsync(async () => {
        const current = await adapter.getFirstAsync<RawOutboxRow>(
          'SELECT * FROM offline_outbox WHERE operation_id = ? AND account_id = ?',
          [operationId, accountId],
        );
        if (!current) {
          throw new OfflineError('OFFLINE_ACCOUNT_MISMATCH', `Operation ${operationId} not found for account`);
        }
        if (current.state !== 'unknown_outcome') {
          throw new OfflineError('OFFLINE_INVALID_STATE', `Cannot replay operation in state ${current.state}`);
        }
        await adapter.runAsync(
          `UPDATE offline_outbox
           SET state = 'queued', next_retry_at = ?
           WHERE operation_id = ? AND account_id = ?`,
          [nowMs, operationId, accountId],
        );
        const row = await adapter.getFirstAsync<RawOutboxRow>(
          'SELECT * FROM offline_outbox WHERE operation_id = ?',
          [operationId],
        );
        return mapRow(row!);
      });
    },

    async listByAccount(accountId: string): Promise<readonly OutboxRecord[]> {
      const rows = await adapter.getAllAsync<RawOutboxRow>(
        'SELECT * FROM offline_outbox WHERE account_id = ? ORDER BY created_at ASC',
        [accountId],
      );
      return rows.map(mapRow);
    },
  };
}
