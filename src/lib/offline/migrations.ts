import { OfflineError, type SqliteAdapter } from './types';

export const OFFLINE_SCHEMA_VERSION = 1;

const MIGRATION_V1_DDL = `
CREATE TABLE IF NOT EXISTS offline_schema_meta (
  version INTEGER PRIMARY KEY,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS offline_drafts (
  account_id TEXT NOT NULL,
  draft_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  expected_revision INTEGER,
  payload_json TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  PRIMARY KEY (account_id, draft_type, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_offline_drafts_account
  ON offline_drafts (account_id, draft_type, entity_id);

CREATE TABLE IF NOT EXISTS offline_draft_quarantine (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  draft_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  raw_payload TEXT NOT NULL,
  reason TEXT NOT NULL,
  quarantined_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS offline_outbox (
  operation_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  operation_type TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  expected_revision INTEGER,
  created_at INTEGER NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at INTEGER NOT NULL,
  state TEXT NOT NULL,
  claim_lease_id TEXT,
  lease_expires_at INTEGER,
  last_error_code TEXT,
  last_error_message TEXT,
  conflict_json TEXT,
  receipt_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_offline_outbox_claim
  ON offline_outbox (account_id, state, next_retry_at, created_at);
`;

export async function runOfflineMigrations(
  adapter: SqliteAdapter,
): Promise<{ readonly fromVersion: number; readonly toVersion: number }> {
  const row = await adapter.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentVersion = Number(row?.user_version ?? 0);

  if (currentVersion > OFFLINE_SCHEMA_VERSION) {
    throw new OfflineError(
      'OFFLINE_SCHEMA_UNSUPPORTED',
      `Unsupported offline SQLite schema version ${currentVersion} > ${OFFLINE_SCHEMA_VERSION}`,
    );
  }

  if (currentVersion === OFFLINE_SCHEMA_VERSION) {
    return { fromVersion: currentVersion, toVersion: OFFLINE_SCHEMA_VERSION };
  }

  await adapter.withTransactionAsync(async () => {
    if (currentVersion < 1) {
      await adapter.execAsync(MIGRATION_V1_DDL);
      await adapter.runAsync(
        'INSERT OR REPLACE INTO offline_schema_meta (version, applied_at) VALUES (?, ?)',
        [1, Date.now()],
      );
      await adapter.execAsync('PRAGMA user_version = 1');
    }
  });

  return { fromVersion: currentVersion, toVersion: OFFLINE_SCHEMA_VERSION };
}
