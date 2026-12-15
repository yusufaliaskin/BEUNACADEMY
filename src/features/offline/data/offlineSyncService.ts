import type { SupabaseClient } from '@supabase/supabase-js';
import type { Result } from '@/contracts/errors';
import {
  ALLOWLISTED_OUTBOX_OPERATIONS,
  createDurableDraftStore,
  createOfflineOutboxEngine,
  createOutboxSyncRunner,
  runOfflineMigrations,
  type DraftType,
  type DurableDraftStore,
  type OfflineOutboxEngine,
  type OutboxOperationType,
  type OutboxRecord,
  type OutboxRpcResult,
  type OutboxSyncRunner,
  type SqliteAdapter,
} from '@/lib/offline';

type RpcClient = Pick<SupabaseClient, 'rpc'>;
type ClientProvider = () => Result<RpcClient>;

const ALLOWLIST = new Set<string>(ALLOWLISTED_OUTBOX_OPERATIONS);
const PERMANENT_SQLSTATES = new Set(['23505', '42501', '22023', '28000', '23503', '22P02']);
const RETRYABLE_SQLSTATES = new Set(['55P03', '429', '503', '502', '504', 'PGRST202', '42883']);

function parsePayload(payloadJson: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(payloadJson);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function buildRpcArgs(op: OutboxRecord, payload: Record<string, unknown>): { fn: OutboxOperationType; args: Record<string, unknown> } {
  switch (op.operationType) {
    case 'enroll_in_course_v2':
      return {
        fn: 'enroll_in_course_v2',
        args: { p_course_id: String(payload.courseId ?? op.entityKey), p_operation_id: op.operationId },
      };
    case 'save_video_position_v2':
      return {
        fn: 'save_video_position_v2',
        args: {
          p_lesson_id: String(payload.lessonId ?? op.entityKey),
          p_position_seconds: Number(payload.positionSeconds ?? 0),
          p_expected_revision: op.expectedRevision ?? payload.expectedRevision ?? 0,
          p_operation_id: op.operationId,
        },
      };
    case 'set_bookmark_v2':
      return {
        fn: 'set_bookmark_v2',
        args: {
          p_lesson_id: String(payload.lessonId ?? op.entityKey),
          p_bookmarked: Boolean(payload.bookmarked ?? true),
          p_operation_id: op.operationId,
        },
      };
    case 'api_save_learning_note_v2':
      return {
        fn: 'api_save_learning_note_v2',
        args: {
          p_lesson_id: String(payload.lessonId ?? op.entityKey),
          p_body: String(payload.body ?? ''),
          p_expected_revision: op.expectedRevision ?? null,
          p_operation_id: op.operationId,
          p_course_id: typeof payload.courseId === 'string' ? payload.courseId : null,
        },
      };
    case 'api_delete_learning_note_v2':
      return {
        fn: 'api_delete_learning_note_v2',
        args: {
          p_lesson_id: String(payload.lessonId ?? op.entityKey),
          p_expected_revision: op.expectedRevision ?? 1,
          p_operation_id: op.operationId,
        },
      };
  }
}

function mapRpcErrorToOutboxResult(error: unknown): OutboxRpcResult {
  const candidate = error && typeof error === 'object' ? (error as { code?: unknown; status?: unknown; message?: unknown }) : {};
  const code = typeof candidate.code === 'string'
    ? candidate.code
    : typeof candidate.status === 'number'
      ? String(candidate.status)
      : 'UNKNOWN';
  const message = typeof candidate.message === 'string' ? candidate.message : 'RPC error';

  if (code === '40001') {
    return { kind: 'conflict', conflict: { code, message }, message };
  }
  if (RETRYABLE_SQLSTATES.has(code)) {
    return { kind: 'retryable', code, message };
  }
  if (PERMANENT_SQLSTATES.has(code)) {
    return { kind: 'failed', code, message };
  }
  return { kind: 'retryable', code, message };
}

/**
 * Executes ONLY the 5 allowlisted OFF3 outbox RPCs against Supabase and maps
 * PostgREST/PostgreSQL SQLSTATEs into deterministic outbox state transitions.
 */
export function createSupabaseOutboxRpcExecutor(getClient: ClientProvider): (op: OutboxRecord) => Promise<OutboxRpcResult> {
  return async (op: OutboxRecord): Promise<OutboxRpcResult> => {
    if (!ALLOWLIST.has(op.operationType)) {
      return {
        kind: 'failed',
        code: 'OFFLINE_OPERATION_FORBIDDEN',
        message: `Operation "${op.operationType}" is online-only and forbidden in the offline outbox.`,
      };
    }

    const clientRes = getClient();
    if (!clientRes.ok) {
      return { kind: 'retryable', code: 'SUPABASE_UNAVAILABLE', message: 'Supabase client unavailable.' };
    }

    const { fn, args } = buildRpcArgs(op, parsePayload(op.payloadJson));
    try {
      const { data, error } = await clientRes.data.rpc(fn, args);
      if (!error) return { kind: 'confirmed', receipt: data ?? null };
      return mapRpcErrorToOutboxResult(error);
    } catch (caught) {
      // Post-send network/timeout ambiguity preserves operation_id for idempotent replay.
      const message = caught instanceof Error ? caught.message : 'Network error';
      return { kind: 'unknown_outcome', code: 'NETWORK_AMBIGUOUS', message };
    }
  };
}

export interface OfflineSyncRuntime {
  readonly draftStore: DurableDraftStore;
  readonly outbox: OfflineOutboxEngine;
  readonly syncRunner: OutboxSyncRunner;
}

export async function createOfflineSyncRuntime(options: {
  readonly adapter: SqliteAdapter;
  readonly getClient: ClientProvider;
  readonly getActiveAccountId: () => string | null;
  readonly nowMs?: () => number;
  readonly leaseDurationMs?: number;
}): Promise<OfflineSyncRuntime> {
  await runOfflineMigrations(options.adapter);
  const draftStore = createDurableDraftStore(options.adapter);
  const outbox = createOfflineOutboxEngine(options.adapter);
  const syncRunner = createOutboxSyncRunner({
    outbox,
    executeRpc: createSupabaseOutboxRpcExecutor(options.getClient),
    getActiveAccountId: options.getActiveAccountId,
    nowMs: options.nowMs,
    leaseDurationMs: options.leaseDurationMs,
  });
  return { draftStore, outbox, syncRunner };
}

/**
 * Lazily opens SQLite on first use so Jest/module imports never trigger native SQLite prematurely,
 * and exposes `close()` for clean teardown.
 */
export function createLazyOfflineSyncRuntime(options: {
  readonly adapterFactory: () => Promise<SqliteAdapter>;
  readonly getClient: ClientProvider;
  readonly getActiveAccountId: () => string | null;
  readonly nowMs?: () => number;
  readonly leaseDurationMs?: number;
}): {
  readonly getRuntime: () => Promise<OfflineSyncRuntime>;
  readonly close: () => Promise<void>;
} {
  let adapter: SqliteAdapter | null = null;
  let pending: Promise<OfflineSyncRuntime> | null = null;
  return {
    getRuntime: () => {
      if (!pending) {
        pending = (async () => {
          adapter = await options.adapterFactory();
          return createOfflineSyncRuntime({
            adapter,
            getClient: options.getClient,
            getActiveAccountId: options.getActiveAccountId,
            nowMs: options.nowMs,
            leaseDurationMs: options.leaseDurationMs,
          });
        })();
      }
      return pending;
    },
    close: async () => {
      const current = adapter;
      adapter = null;
      pending = null;
      await current?.closeAsync();
    },
  };
}

/**
 * One-time idempotent migration helper from legacy SecureStore/localStorage assessment
 * drafts into OFF3 SQLite `DurableDraftStore`. Legacy key is removed ONLY after SQLite save succeeds.
 */
export async function migrateLegacyAssessmentDraftToSqlite(input: {
  readonly draftStore: DurableDraftStore;
  readonly accountId: string;
  readonly draftType: Extract<DraftType, 'quiz' | 'final'>;
  readonly entityId: string;
  readonly readLegacyJson: () => Promise<unknown | null>;
  readonly removeLegacyKey: () => Promise<void>;
  readonly expectedRevision?: number | null;
}): Promise<boolean> {
  const existing = await input.draftStore.loadDraft(input.accountId, input.draftType, input.entityId);
  if (existing.status === 'ok') {
    await input.removeLegacyKey();
    return false;
  }
  const legacyPayload = await input.readLegacyJson();
  if (!legacyPayload) return false;

  await input.draftStore.saveDraft({
    accountId: input.accountId,
    draftType: input.draftType,
    entityId: input.entityId,
    schemaVersion: 1,
    expectedRevision: input.expectedRevision ?? null,
    payload: legacyPayload,
  });
  await input.removeLegacyKey();
  return true;
}
