import type { OfflineOutboxEngine } from './outboxEngine';
import type { OutboxRecord, OutboxState } from './types';

export type SyncTrigger = 'foreground' | 'reconnect' | 'manual' | 'enqueue';

export type OutboxRpcResult =
  | { readonly kind: 'confirmed'; readonly receipt: unknown }
  | { readonly kind: 'conflict'; readonly conflict: unknown; readonly message: string }
  | { readonly kind: 'retryable'; readonly code: string; readonly message: string }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string }
  | { readonly kind: 'unknown_outcome'; readonly code: string; readonly message: string };

export interface OutboxSyncStatusSnapshot {
  readonly accountId: string;
  readonly counts: Readonly<Record<OutboxState, number>>;
  readonly draining: boolean;
}

export interface DrainSummary {
  readonly trigger: SyncTrigger;
  readonly confirmed: number;
  readonly conflict: number;
  readonly retryable: number;
  readonly failed: number;
  readonly unknownOutcome: number;
  readonly abortedByAccountSwitch: boolean;
}

export interface CreateOutboxSyncRunnerOptions {
  readonly outbox: OfflineOutboxEngine;
  readonly executeRpc: (op: OutboxRecord) => Promise<OutboxRpcResult>;
  readonly getActiveAccountId: () => string | null;
  readonly nowMs?: () => number;
  readonly leaseDurationMs?: number;
}

export interface OutboxSyncRunner {
  drainOnce(trigger: SyncTrigger): Promise<DrainSummary>;
  getStatusSnapshot(accountId: string): Promise<OutboxSyncStatusSnapshot>;
}

const DEFAULT_LEASE_MS = 30_000;

export function createOutboxSyncRunner(options: CreateOutboxSyncRunnerOptions): OutboxSyncRunner {
  const {
    outbox,
    executeRpc,
    getActiveAccountId,
    nowMs = () => Date.now(),
    leaseDurationMs = DEFAULT_LEASE_MS,
  } = options;

  let activeDrain: Promise<DrainSummary> | null = null;

  const runDrain = async (trigger: SyncTrigger): Promise<DrainSummary> => {
    const startAccount = getActiveAccountId();
    let confirmed = 0;
    let conflict = 0;
    let retryable = 0;
    let failed = 0;
    let unknownOutcome = 0;
    let abortedByAccountSwitch = false;

    if (!startAccount) {
      return {
        trigger,
        confirmed,
        conflict,
        retryable,
        failed,
        unknownOutcome,
        abortedByAccountSwitch,
      };
    }

    while (true) {
      const currentAccount = getActiveAccountId();
      if (currentAccount !== startAccount) {
        abortedByAccountSwitch = true;
        break;
      }

      const op = await outbox.claimNext(startAccount, nowMs(), leaseDurationMs);
      if (!op) break;

      const leaseId = op.claimLeaseId;
      if (!leaseId) break;

      let result: OutboxRpcResult;
      try {
        result = await executeRpc(op);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown RPC execution error';
        result = { kind: 'unknown_outcome', code: 'NETWORK_EXCEPTION', message };
      }

      // Fence post-send state transitions if account switched while RPC was in flight
      if (getActiveAccountId() !== startAccount) {
        await outbox.markUnknownOutcome(
          startAccount,
          op.operationId,
          leaseId,
          'ACCOUNT_SWITCHED',
          'Account switched while operation was in flight',
        );
        unknownOutcome += 1;
        abortedByAccountSwitch = true;
        break;
      }

      switch (result.kind) {
        case 'confirmed':
          await outbox.markConfirmed(startAccount, op.operationId, leaseId, result.receipt);
          confirmed += 1;
          break;
        case 'conflict':
          await outbox.markConflict(
            startAccount,
            op.operationId,
            leaseId,
            result.conflict,
            result.message,
          );
          conflict += 1;
          break;
        case 'retryable':
          await outbox.markRetryable(
            startAccount,
            op.operationId,
            leaseId,
            result.code,
            result.message,
            nowMs(),
          );
          retryable += 1;
          break;
        case 'failed':
          await outbox.markFailed(
            startAccount,
            op.operationId,
            leaseId,
            result.code,
            result.message,
          );
          failed += 1;
          break;
        case 'unknown_outcome':
          await outbox.markUnknownOutcome(
            startAccount,
            op.operationId,
            leaseId,
            result.code,
            result.message,
          );
          unknownOutcome += 1;
          break;
      }
    }

    return {
      trigger,
      confirmed,
      conflict,
      retryable,
      failed,
      unknownOutcome,
      abortedByAccountSwitch,
    };
  };

  return {
    async drainOnce(trigger: SyncTrigger): Promise<DrainSummary> {
      if (activeDrain) {
        await activeDrain;
        return {
          trigger,
          confirmed: 0,
          conflict: 0,
          retryable: 0,
          failed: 0,
          unknownOutcome: 0,
          abortedByAccountSwitch: false,
        };
      }
      activeDrain = runDrain(trigger);
      try {
        return await activeDrain;
      } finally {
        activeDrain = null;
      }
    },

    async getStatusSnapshot(accountId: string): Promise<OutboxSyncStatusSnapshot> {
      const ops = await outbox.listByAccount(accountId);
      const counts: Record<OutboxState, number> = {
        queued: 0,
        syncing: 0,
        confirmed: 0,
        conflict: 0,
        failed: 0,
        unknown_outcome: 0,
      };
      for (const op of ops) {
        counts[op.state] += 1;
      }
      return {
        accountId,
        counts,
        draining: activeDrain !== null,
      };
    },
  };
}
