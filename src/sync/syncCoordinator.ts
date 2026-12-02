import { type AppError } from '@/contracts/errors';
import type {
  OutboxRecord,
  SyncStatusSnapshot,
  UserId,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import type { LocalStore } from '@/storage/sqlite/localStore';
import type { SqliteDriver } from '@/storage/sqlite/driver';
import type { SqliteOutboxRepository } from './outboxRepository';

export type SyncTransportResult =
  | { readonly ok: true; readonly receipt?: VerifiedQuizReceipt }
  | { readonly ok: false; readonly error: AppError };

export interface SyncTransport {
  execute(record: OutboxRecord, signal: AbortSignal): Promise<SyncTransportResult>;
}

export interface SyncRunOptions {
  readonly batchSize?: number;
  readonly maxAttemptsPerRun?: number;
  readonly staleInFlightMs?: number;
  readonly now?: Date;
}

export interface SyncRunSummary {
  readonly accountId: UserId;
  readonly recoveredStaleCount: number;
  readonly attemptedCount: number;
  readonly verifiedCount: number;
  readonly retryableCount: number;
  readonly conflictCount: number;
  readonly terminalCount: number;
  readonly cancelled: boolean;
}

export interface SyncCoordinatorOptions {
  readonly accountId: UserId;
  readonly db: SqliteDriver;
  readonly outbox: SqliteOutboxRepository;
  readonly localStore: LocalStore;
  readonly transport: SyncTransport;
  readonly random?: () => number;
}

const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 300_000;
const DEFAULT_STALE_IN_FLIGHT_MS = 60_000;
const DEFAULT_BATCH_SIZE = 10;
const DEFAULT_MAX_ATTEMPTS_PER_RUN = 20;

export function computeBackoffMs(attemptCount: number, randomValue: number): number {
  const exponent = Math.max(0, attemptCount - 1);
  const exponential = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, exponent));
  const clampedRandom = Math.min(1, Math.max(0, randomValue));
  const jitter = Math.round(exponential * 0.25 * clampedRandom);
  return exponential + jitter;
}

function isTerminalError(error: AppError): boolean {
  return (
    error.code === 'FORBIDDEN' ||
    error.code === 'VALIDATION' ||
    error.code === 'NOT_FOUND'
  );
}

/**
 * Single-coordinator per-account sync engine.
 * Recovers stale IN_FLIGHT entries, enforces exponential backoff + jitter,
 * applies revision-guarded acks, and persists quiz receipts atomically.
 */
export class SyncCoordinator {
  private readonly accountId: UserId;
  private readonly db: SqliteDriver;
  private readonly outbox: SqliteOutboxRepository;
  private readonly localStore: LocalStore;
  private readonly transport: SyncTransport;
  private readonly random: () => number;
  private abortController: AbortController | null = null;
  private activeRun: Promise<SyncRunSummary> | null = null;
  private cancelled = false;

  constructor(options: SyncCoordinatorOptions) {
    this.accountId = options.accountId;
    this.db = options.db;
    this.outbox = options.outbox;
    this.localStore = options.localStore;
    this.transport = options.transport;
    this.random = options.random ?? Math.random;
  }

  cancel(): void {
    this.cancelled = true;
    this.abortController?.abort();
  }

  async getStatusSnapshot(): Promise<SyncStatusSnapshot> {
    const res = await this.outbox.getStatusSnapshot(this.accountId);
    if (!res.ok) {
      throw res.error;
    }
    return res.data;
  }

  async syncOnce(options: SyncRunOptions = {}): Promise<SyncRunSummary> {
    if (this.activeRun) {
      return this.activeRun;
    }

    this.cancelled = false;
    this.abortController = new AbortController();
    const runPromise = this.executeRun(options, this.abortController.signal).finally(() => {
      this.activeRun = null;
      this.abortController = null;
    });
    this.activeRun = runPromise;
    return runPromise;
  }

  private async executeRun(
    options: SyncRunOptions,
    signal: AbortSignal,
  ): Promise<SyncRunSummary> {
    const now = options.now ?? new Date();
    const nowIso = now.toISOString();
    const staleMs = options.staleInFlightMs ?? DEFAULT_STALE_IN_FLIGHT_MS;
    const olderThanIso = new Date(now.getTime() - staleMs).toISOString();
    const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
    const maxAttempts = options.maxAttemptsPerRun ?? DEFAULT_MAX_ATTEMPTS_PER_RUN;

    const recoveredRes = await this.outbox.recoverStaleInFlight(this.accountId, olderThanIso);
    const recoveredStaleCount = recoveredRes.ok ? recoveredRes.data : 0;

    let attemptedCount = 0;
    let verifiedCount = 0;
    let retryableCount = 0;
    let conflictCount = 0;
    let terminalCount = 0;

    while (!this.cancelled && !signal.aborted && attemptedCount < maxAttempts) {
      const remainingBudget = Math.min(batchSize, maxAttempts - attemptedCount);
      const batchRes = await this.outbox.claimNextBatch(this.accountId, remainingBudget, nowIso);
      if (!batchRes.ok || batchRes.data.length === 0) {
        break;
      }

      for (const record of batchRes.data) {
        if (this.cancelled || signal.aborted || record.accountId !== this.accountId) {
          break;
        }
        attemptedCount += 1;

        const result = await this.transport.execute(record, signal);
        if (this.cancelled || signal.aborted) {
          break;
        }

        if (result.ok) {
          await this.db.withTransaction(async (tx) => {
            if (result.receipt) {
              await this.localStore.saveVerifiedReceiptInTx(tx, result.receipt);
            }
            await this.outbox.markVerifiedInTx(tx, {
              operationId: record.operationId,
              accountId: this.accountId,
              expectedRevision: record.revision,
              verifiedAtUtc: nowIso,
            });
          });
          verifiedCount += 1;
          continue;
        }

        const error = result.error;
        if (error.code === 'CONFLICT') {
          await this.outbox.markConflict({
            operationId: record.operationId,
            accountId: this.accountId,
            errorCode: error.code,
          });
          conflictCount += 1;
        } else if (isTerminalError(error)) {
          await this.outbox.markTerminal({
            operationId: record.operationId,
            accountId: this.accountId,
            errorCode: error.code,
          });
          terminalCount += 1;
        } else {
          const backoffMs = computeBackoffMs(record.attemptCount, this.random());
          const nextRetryAtUtc = new Date(now.getTime() + backoffMs).toISOString();
          await this.outbox.markRetryable({
            operationId: record.operationId,
            accountId: this.accountId,
            errorCode: error.code,
            nextRetryAtUtc,
          });
          retryableCount += 1;
        }
      }
    }

    return {
      accountId: this.accountId,
      recoveredStaleCount,
      attemptedCount,
      verifiedCount,
      retryableCount,
      conflictCount,
      terminalCount,
      cancelled: this.cancelled || signal.aborted,
    };
  }
}
