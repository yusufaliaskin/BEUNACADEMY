import {
  OfflineError,
  type DraftLoadResult,
  type DraftType,
  type DurableDraftRecord,
  type SaveDraftInput,
  type SqliteAdapter,
} from './types';

interface RawDraftRow {
  account_id: string;
  draft_type: DraftType;
  entity_id: string;
  schema_version: number;
  expected_revision: number | null;
  payload_json: string;
  size_bytes: number;
  updated_at: number;
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function makeQuarantineId(): string {
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface DurableDraftStore {
  saveDraft(input: SaveDraftInput): Promise<DurableDraftRecord>;
  loadDraft(
    accountId: string,
    draftType: DraftType,
    entityId: string,
    maxSupportedSchemaVersion?: number,
  ): Promise<DraftLoadResult>;
  listDrafts(accountId: string): Promise<readonly DurableDraftRecord[]>;
  deleteDraft(accountId: string, draftType: DraftType, entityId: string): Promise<void>;
}

export function createDurableDraftStore(adapter: SqliteAdapter): DurableDraftStore {
  return {
    async saveDraft(input: SaveDraftInput): Promise<DurableDraftRecord> {
      const payloadJson = JSON.stringify(input.payload);
      const sizeBytes = utf8ByteLength(payloadJson);
      const updatedAt = input.nowMs ?? Date.now();
      const expectedRevision = input.expectedRevision ?? null;

      try {
        await adapter.withTransactionAsync(async () => {
          await adapter.runAsync(
            `INSERT OR REPLACE INTO offline_drafts
             (account_id, draft_type, entity_id, schema_version, expected_revision, payload_json, size_bytes, updated_at, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              input.accountId,
              input.draftType,
              input.entityId,
              input.schemaVersion,
              expectedRevision,
              payloadJson,
              sizeBytes,
              updatedAt,
              'active',
            ],
          );
        });
      } catch (err) {
        if (err instanceof OfflineError) throw err;
        throw new OfflineError('OFFLINE_WRITE_FAILED', 'Failed to persist offline draft', err);
      }

      return {
        accountId: input.accountId,
        draftType: input.draftType,
        entityId: input.entityId,
        schemaVersion: input.schemaVersion,
        expectedRevision,
        payload: input.payload,
        sizeBytes,
        updatedAt,
      };
    },

    async loadDraft(
      accountId: string,
      draftType: DraftType,
      entityId: string,
      maxSupportedSchemaVersion = 1,
    ): Promise<DraftLoadResult> {
      const row = await adapter.getFirstAsync<RawDraftRow>(
        `SELECT account_id, draft_type, entity_id, schema_version, expected_revision, payload_json, size_bytes, updated_at
         FROM offline_drafts
         WHERE account_id = ? AND draft_type = ? AND entity_id = ?`,
        [accountId, draftType, entityId],
      );

      if (!row) return { status: 'missing' };

      if (row.schema_version > maxSupportedSchemaVersion) {
        const reason = `Unsupported draft schema version ${row.schema_version}`;
        await adapter.withTransactionAsync(async () => {
          await adapter.runAsync(
            `INSERT INTO offline_draft_quarantine (id, account_id, draft_type, entity_id, raw_payload, reason, quarantined_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [makeQuarantineId(), accountId, draftType, entityId, row.payload_json, reason, Date.now()],
          );
          await adapter.runAsync(
            'DELETE FROM offline_drafts WHERE account_id = ? AND draft_type = ? AND entity_id = ?',
            [accountId, draftType, entityId],
          );
        });
        return { status: 'quarantined', reason, rawPayload: row.payload_json };
      }

      try {
        const payload = JSON.parse(row.payload_json) as unknown;
        return {
          status: 'ok',
          draft: {
            accountId: row.account_id,
            draftType: row.draft_type,
            entityId: row.entity_id,
            schemaVersion: row.schema_version,
            expectedRevision: row.expected_revision,
            payload,
            sizeBytes: row.size_bytes,
            updatedAt: row.updated_at,
          },
        };
      } catch {
        const reason = 'Corrupt JSON payload in offline draft';
        await adapter.withTransactionAsync(async () => {
          await adapter.runAsync(
            `INSERT INTO offline_draft_quarantine (id, account_id, draft_type, entity_id, raw_payload, reason, quarantined_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [makeQuarantineId(), accountId, draftType, entityId, row.payload_json, reason, Date.now()],
          );
          await adapter.runAsync(
            'DELETE FROM offline_drafts WHERE account_id = ? AND draft_type = ? AND entity_id = ?',
            [accountId, draftType, entityId],
          );
        });
        return { status: 'quarantined', reason, rawPayload: row.payload_json };
      }
    },

    async listDrafts(accountId: string): Promise<readonly DurableDraftRecord[]> {
      const rows = await adapter.getAllAsync<RawDraftRow>(
        `SELECT account_id, draft_type, entity_id, schema_version, expected_revision, payload_json, size_bytes, updated_at
         FROM offline_drafts
         WHERE account_id = ?
         ORDER BY updated_at DESC`,
        [accountId],
      );
      const result: DurableDraftRecord[] = [];
      for (const row of rows) {
        try {
          result.push({
            accountId: row.account_id,
            draftType: row.draft_type,
            entityId: row.entity_id,
            schemaVersion: row.schema_version,
            expectedRevision: row.expected_revision,
            payload: JSON.parse(row.payload_json) as unknown,
            sizeBytes: row.size_bytes,
            updatedAt: row.updated_at,
          });
        } catch {
          // Corrupt rows are quarantined on loadDraft; skip in summary listing
        }
      }
      return result;
    },

    async deleteDraft(accountId: string, draftType: DraftType, entityId: string): Promise<void> {
      await adapter.runAsync(
        'DELETE FROM offline_drafts WHERE account_id = ? AND draft_type = ? AND entity_id = ?',
        [accountId, draftType, entityId],
      );
    },
  };
}
