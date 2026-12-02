import { AppError } from '@/contracts/errors';
import type { LearningNote, OutboxEnqueueInput, UserId } from '@/contracts/models';
import type { SqliteOutboxRepository } from '@/sync/outboxRepository';
import type { SqliteDriver } from './driver';
import type { LocalStore } from './localStore';

export async function queueNoteMutation(input: {
  db: SqliteDriver;
  store: LocalStore;
  outbox: SqliteOutboxRepository;
  accountId: UserId;
  note: LearningNote;
  operation: OutboxEnqueueInput<unknown>;
}): Promise<void> {
  const { db, store, outbox, accountId, note, operation } = input;
  if (note.profileId !== accountId || operation.accountId !== accountId || operation.entityId !== note.id) {
    throw new AppError({ code: 'FORBIDDEN', messageKey: 'learning.accountMismatch', safeMessage: 'Not hesabı doğrulanamadı.' });
  }
  await db.withTransaction(async (tx) => {
    const existing = await tx.get<{ payload_hash: string; account_id: string }>('SELECT payload_hash, account_id FROM outbox WHERE operation_id = ?', [operation.operationId]);
    if (existing && (existing.account_id !== accountId || existing.payload_hash !== operation.payloadHash)) {
      throw new AppError({ code: 'CONFLICT', messageKey: 'learning.operationConflict', safeMessage: 'Not işlemi çakıştı.' });
    }
    if (existing) return;
    const current = await tx.get<{ revision: number }>('SELECT revision FROM learning_notes WHERE id = ? AND profile_id = ?', [note.id, accountId]);
    if ((current && current.revision !== note.revision - 1) || (!current && note.revision !== 1)) {
      throw new AppError({ code: 'CONFLICT', messageKey: 'learning.noteConflict', safeMessage: 'Yerel not revizyonu değişti.' });
    }
    const previous = await tx.get<{ operation_id: string }>(
      `SELECT operation_id FROM outbox WHERE account_id = ? AND entity_id = ?
       AND kind IN ('note_upsert', 'note_delete') AND status != 'VERIFIED'
       ORDER BY created_at DESC, rowid DESC LIMIT 1`, [accountId, note.id],
    );
    await store.upsertNoteInTx(tx, note);
    await outbox.enqueueInTx(tx, { ...operation, dependsOnOperationId: previous?.operation_id ?? operation.dependsOnOperationId });
  });
}
