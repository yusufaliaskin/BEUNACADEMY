import { type AppErrorCode, type Result, ok } from '@/contracts/errors';
import type {
  IsoUtcTimestamp,
  OperationId,
  OutboxEnqueueInput,
  OutboxOperationKind,
  OutboxRecord,
  OutboxStatus,
  SyncStatusSnapshot,
  UserId,
} from '@/contracts/models';
import type { SyncOutboxPort } from '@/contracts/repositories';
import { assertNoForbiddenSecrets } from '@/storage/sqlite/accountDbManager';
import type { SqliteDriver, SqliteExecutor } from '@/storage/sqlite/driver';

interface OutboxRow extends Record<string, unknown> {
  operation_id: string;
  account_id: string;
  entity_id: string;
  kind: OutboxOperationKind;
  payload_json: string;
  payload_hash: string;
  revision: number;
  created_at: string;
  updated_at: string;
  status: OutboxStatus;
  attempt_count: number;
  next_retry_at: string | null;
  last_error_code: AppErrorCode | null;
  depends_on_operation_id: string | null;
}

function mapOutboxRow<TPayload>(row: OutboxRow): OutboxRecord<TPayload> {
  return {
    operationId: row.operation_id,
    accountId: row.account_id,
    entityId: row.entity_id,
    kind: row.kind,
    payload: JSON.parse(row.payload_json) as TPayload,
    payloadHash: row.payload_hash,
    revision: row.revision,
    createdAt: row.created_at,
    status: row.status,
    attemptCount: row.attempt_count,
    nextRetryAt: row.next_retry_at,
    lastErrorCode: row.last_error_code,
    dependsOnOperationId: row.depends_on_operation_id,
  };
}

/**
 * Durable SQLite-backed implementation of `SyncOutboxPort`.
 * Supports atomic enqueue inside caller transactions and revision-guarded acks.
 */
export class SqliteOutboxRepository implements SyncOutboxPort {
  private readonly driver: SqliteDriver;

  constructor(driver: SqliteDriver) {
    this.driver = driver;
  }

  async enqueueInTx<TPayload>(
    tx: SqliteExecutor,
    input: OutboxEnqueueInput<TPayload>,
    nowIso: IsoUtcTimestamp = new Date().toISOString(),
  ): Promise<OutboxRecord<TPayload>> {
    assertNoForbiddenSecrets(input.payload);
    const payloadJson = JSON.stringify(input.payload);
    const dependsOn = input.dependsOnOperationId ?? null;

    await tx.run(
      `INSERT INTO outbox (
         operation_id, account_id, entity_id, kind, payload_json, payload_hash,
         revision, created_at, updated_at, status, attempt_count, next_retry_at,
         last_error_code, depends_on_operation_id
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, NULL, NULL, ?)
       ON CONFLICT(operation_id) DO UPDATE SET
         payload_json = excluded.payload_json,
         payload_hash = excluded.payload_hash,
         revision = excluded.revision,
         updated_at = excluded.updated_at,
         status = 'PENDING',
         next_retry_at = NULL,
         last_error_code = NULL,
         depends_on_operation_id = excluded.depends_on_operation_id
       WHERE excluded.revision > outbox.revision`,
      [
        input.operationId,
        input.accountId,
        input.entityId,
        input.kind,
        payloadJson,
        input.payloadHash,
        input.revision,
        nowIso,
        nowIso,
        dependsOn,
      ],
    );

    const row = await tx.get<OutboxRow>(
      'SELECT * FROM outbox WHERE operation_id = ? AND account_id = ?',
      [input.operationId, input.accountId],
    );
    if (!row) {
      return {
        operationId: input.operationId,
        accountId: input.accountId,
        entityId: input.entityId,
        kind: input.kind,
        payload: input.payload,
        payloadHash: input.payloadHash,
        revision: input.revision,
        createdAt: nowIso,
        status: 'PENDING',
        attemptCount: 0,
        nextRetryAt: null,
        lastErrorCode: null,
        dependsOnOperationId: dependsOn,
      };
    }
    return mapOutboxRow<TPayload>(row);
  }

  async enqueue<TPayload>(
    input: OutboxEnqueueInput<TPayload>,
  ): Promise<Result<OutboxRecord<TPayload>>> {
    const record = await this.driver.withTransaction((tx) => this.enqueueInTx(tx, input));
    return ok(record);
  }

  async claimNextBatch(
    accountId: UserId,
    limit: number,
    nowIso: IsoUtcTimestamp = new Date().toISOString(),
  ): Promise<Result<readonly OutboxRecord[]>> {
    const claimed = await this.driver.withTransaction(async (tx) => {
      const candidates = await tx.all<OutboxRow>(
        `SELECT o.*
         FROM outbox o
         WHERE o.account_id = ?
           AND (
             o.status = 'PENDING'
             OR (o.status = 'RETRYABLE' AND (o.next_retry_at IS NULL OR o.next_retry_at <= ?))
           )
           AND (
             o.depends_on_operation_id IS NULL
             OR EXISTS (
               SELECT 1 FROM outbox dep
               WHERE dep.operation_id = o.depends_on_operation_id
                 AND dep.account_id = o.account_id
                 AND dep.status = 'VERIFIED'
             )
           )
         ORDER BY o.created_at ASC
         LIMIT ?`,
        [accountId, nowIso, Math.max(0, limit)],
      );

      const claimedRows: OutboxRecord[] = [];
      for (const row of candidates) {
        await tx.run(
          `UPDATE outbox
           SET status = 'IN_FLIGHT',
               attempt_count = attempt_count + 1,
               updated_at = ?
           WHERE operation_id = ? AND account_id = ?`,
          [nowIso, row.operation_id, accountId],
        );
        const updated = await tx.get<OutboxRow>(
          'SELECT * FROM outbox WHERE operation_id = ? AND account_id = ?',
          [row.operation_id, accountId],
        );
        if (updated) {
          claimedRows.push(mapOutboxRow(updated));
        }
      }
      return claimedRows;
    });

    return ok(claimed);
  }

  async recoverStaleInFlight(
    accountId: UserId,
    olderThanUtc: IsoUtcTimestamp,
  ): Promise<Result<number>> {
    const nowIso = new Date().toISOString();
    const res = await this.driver.run(
      `UPDATE outbox
       SET status = 'RETRYABLE',
           updated_at = ?
       WHERE account_id = ?
         AND status = 'IN_FLIGHT'
         AND updated_at <= ?`,
      [nowIso, accountId, olderThanUtc],
    );
    return ok(res.changes);
  }

  async markVerifiedInTx(
    tx: SqliteExecutor,
    input: {
      readonly operationId: OperationId;
      readonly accountId: UserId;
      readonly expectedRevision: number;
      readonly verifiedAtUtc: IsoUtcTimestamp;
    },
  ): Promise<void> {
    const res = await tx.run(
      `UPDATE outbox
       SET status = 'VERIFIED',
           updated_at = ?,
           last_error_code = NULL,
           next_retry_at = NULL
       WHERE operation_id = ?
         AND account_id = ?
         AND revision = ?`,
      [input.verifiedAtUtc, input.operationId, input.accountId, input.expectedRevision],
    );

    if (res.changes > 0) {
      await tx.run(
        `INSERT INTO sync_metadata (account_id, last_synced_at)
         VALUES (?, ?)
         ON CONFLICT(account_id) DO UPDATE SET last_synced_at = excluded.last_synced_at`,
        [input.accountId, input.verifiedAtUtc],
      );
    }
  }

  async markVerified(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly expectedRevision: number;
    readonly verifiedAtUtc: IsoUtcTimestamp;
  }): Promise<Result<void>> {
    await this.driver.withTransaction((tx) => this.markVerifiedInTx(tx, input));
    return ok(undefined);
  }

  async markRetryable(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly errorCode: AppErrorCode;
    readonly nextRetryAtUtc: IsoUtcTimestamp;
  }): Promise<Result<void>> {
    const nowIso = new Date().toISOString();
    await this.driver.run(
      `UPDATE outbox
       SET status = 'RETRYABLE',
           last_error_code = ?,
           next_retry_at = ?,
           updated_at = ?
       WHERE operation_id = ?
         AND account_id = ?
         AND status = 'IN_FLIGHT'`,
      [input.errorCode, input.nextRetryAtUtc, nowIso, input.operationId, input.accountId],
    );
    return ok(undefined);
  }

  async markConflict(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly errorCode: AppErrorCode;
  }): Promise<Result<void>> {
    const nowIso = new Date().toISOString();
    await this.driver.run(
      `UPDATE outbox
       SET status = 'CONFLICT',
           last_error_code = ?,
           next_retry_at = NULL,
           updated_at = ?
       WHERE operation_id = ?
         AND account_id = ?
         AND status = 'IN_FLIGHT'`,
      [input.errorCode, nowIso, input.operationId, input.accountId],
    );
    return ok(undefined);
  }

  async markTerminal(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly errorCode: AppErrorCode;
  }): Promise<Result<void>> {
    const nowIso = new Date().toISOString();
    await this.driver.run(
      `UPDATE outbox
       SET status = 'TERMINAL',
           last_error_code = ?,
           next_retry_at = NULL,
           updated_at = ?
       WHERE operation_id = ?
         AND account_id = ?
         AND status = 'IN_FLIGHT'`,
      [input.errorCode, nowIso, input.operationId, input.accountId],
    );
    return ok(undefined);
  }

  async getRecord(operationId: OperationId, accountId: UserId): Promise<OutboxRecord | null> {
    const row = await this.driver.get<OutboxRow>(
      'SELECT * FROM outbox WHERE operation_id = ? AND account_id = ?',
      [operationId, accountId],
    );
    return row ? mapOutboxRow(row) : null;
  }

  async getStatusSnapshot(accountId: UserId): Promise<Result<SyncStatusSnapshot>> {
    const counts = await this.driver.get<{
      pending_count: number;
      in_flight_count: number;
      conflict_count: number;
      terminal_error_count: number;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN status IN ('PENDING', 'RETRYABLE') THEN 1 ELSE 0 END), 0) AS pending_count,
         COALESCE(SUM(CASE WHEN status = 'IN_FLIGHT' THEN 1 ELSE 0 END), 0) AS in_flight_count,
         COALESCE(SUM(CASE WHEN status = 'CONFLICT' THEN 1 ELSE 0 END), 0) AS conflict_count,
         COALESCE(SUM(CASE WHEN status = 'TERMINAL' THEN 1 ELSE 0 END), 0) AS terminal_error_count
       FROM outbox
       WHERE account_id = ?`,
      [accountId],
    );

    const meta = await this.driver.get<{ last_synced_at: string | null }>(
      'SELECT last_synced_at FROM sync_metadata WHERE account_id = ?',
      [accountId],
    );

    return ok({
      accountId,
      pendingCount: counts?.pending_count ?? 0,
      inFlightCount: counts?.in_flight_count ?? 0,
      conflictCount: counts?.conflict_count ?? 0,
      terminalErrorCount: counts?.terminal_error_count ?? 0,
      lastSyncedAt: meta?.last_synced_at ?? null,
    });
  }

  async purgeAccountOutbox(accountId: UserId): Promise<Result<void>> {
    await this.driver.withTransaction(async (tx) => {
      await tx.run('DELETE FROM outbox WHERE account_id = ?', [accountId]);
      await tx.run('DELETE FROM sync_metadata WHERE account_id = ?', [accountId]);
    });
    return ok(undefined);
  }
}
