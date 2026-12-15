export type SqliteBindValue = string | number | null | Uint8Array;

export interface SqliteRunResult {
  readonly changes: number;
  readonly lastInsertRowId: number;
}

export interface SqliteAdapter {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: readonly SqliteBindValue[]): Promise<SqliteRunResult>;
  getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params?: readonly SqliteBindValue[],
  ): Promise<T | null>;
  getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params?: readonly SqliteBindValue[],
  ): Promise<T[]>;
  withTransactionAsync<T>(fn: () => Promise<T>): Promise<T>;
  closeAsync(): Promise<void>;
}

export type OfflineErrorCode =
  | 'OFFLINE_OPERATION_FORBIDDEN'
  | 'OFFLINE_WRITE_FAILED'
  | 'OFFLINE_SCHEMA_UNSUPPORTED'
  | 'OFFLINE_CORRUPT_DATA'
  | 'OFFLINE_ACCOUNT_MISMATCH'
  | 'OFFLINE_LEASE_MISMATCH'
  | 'OFFLINE_INVALID_STATE';

export class OfflineError extends Error {
  readonly code: OfflineErrorCode;

  constructor(code: OfflineErrorCode, message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'OfflineError';
    this.code = code;
  }
}

export type DraftType =
  | 'quiz'
  | 'final'
  | 'instructor_course'
  | 'module'
  | 'lesson'
  | 'content_block'
  | 'quiz_builder';

export interface SaveDraftInput {
  readonly accountId: string;
  readonly draftType: DraftType;
  readonly entityId: string;
  readonly schemaVersion: number;
  readonly expectedRevision?: number | null;
  readonly payload: unknown;
  readonly nowMs?: number;
}

export interface DurableDraftRecord {
  readonly accountId: string;
  readonly draftType: DraftType;
  readonly entityId: string;
  readonly schemaVersion: number;
  readonly expectedRevision: number | null;
  readonly payload: unknown;
  readonly sizeBytes: number;
  readonly updatedAt: number;
}

export type DraftLoadResult =
  | { readonly status: 'ok'; readonly draft: DurableDraftRecord }
  | { readonly status: 'missing' }
  | { readonly status: 'quarantined'; readonly reason: string; readonly rawPayload: string };

export const ALLOWLISTED_OUTBOX_OPERATIONS = [
  'enroll_in_course_v2',
  'save_video_position_v2',
  'set_bookmark_v2',
  'api_save_learning_note_v2',
  'api_delete_learning_note_v2',
] as const;

export type OutboxOperationType = (typeof ALLOWLISTED_OUTBOX_OPERATIONS)[number];

export type OutboxState =
  | 'queued'
  | 'syncing'
  | 'confirmed'
  | 'conflict'
  | 'failed'
  | 'unknown_outcome';

export interface EnqueueOutboxInput {
  readonly accountId: string;
  readonly operationType: OutboxOperationType;
  readonly entityKey: string;
  readonly payload: unknown;
  readonly expectedRevision?: number | null;
  readonly operationId?: string;
  readonly nowMs?: number;
}

export interface OutboxRecord {
  readonly operationId: string;
  readonly accountId: string;
  readonly operationType: OutboxOperationType;
  readonly entityKey: string;
  readonly payloadJson: string;
  readonly expectedRevision: number | null;
  readonly createdAt: number;
  readonly attemptCount: number;
  readonly nextRetryAt: number;
  readonly state: OutboxState;
  readonly claimLeaseId: string | null;
  readonly leaseExpiresAt: number | null;
  readonly lastErrorCode: string | null;
  readonly lastErrorMessage: string | null;
  readonly conflictJson: string | null;
  readonly receiptJson: string | null;
}
