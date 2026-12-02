import { AppError } from '@/contracts/errors';
import type { AppErrorCode } from '@/contracts/errors';
import type { OutboxStatus } from '@/contracts/models';
import { sha256Hex } from '@/features/assessment/domain/canonicalHash';
import type { SqliteOutboxRepository } from '@/sync/outboxRepository';
import type { SqliteDriver, SqliteExecutor } from './driver';

export interface LessonCompletionIntent { readonly operationId: string; readonly status: OutboxStatus; readonly lastErrorCode: AppErrorCode | null }
export class LessonCompletionIntentStore {
  private readonly inFlight = new Map<string, Promise<LessonCompletionIntent>>();
  constructor(private readonly db: SqliteDriver, private readonly outbox: SqliteOutboxRepository) {}
  private async find(tx: SqliteExecutor, accountId: string, lessonId: string): Promise<LessonCompletionIntent | null> {
    const row = await tx.get<{ operation_id: string; status: OutboxStatus; last_error_code: AppErrorCode | null }>(
      `SELECT operation_id, status, last_error_code FROM outbox WHERE account_id = ? AND entity_id = ?
       AND kind = 'lesson_complete' AND status != 'VERIFIED' ORDER BY created_at DESC, rowid DESC LIMIT 1`, [accountId, lessonId]);
    return row ? { operationId: row.operation_id, status: row.status, lastErrorCode: row.last_error_code } : null;
  }
  get(accountId: string, lessonId: string): Promise<LessonCompletionIntent | null> { return this.find(this.db, accountId, lessonId); }
  async enqueue(accountId: string, lessonId: string, operationId: string): Promise<LessonCompletionIntent> {
    if (!accountId.trim() || !lessonId.trim() || !operationId.trim()) throw new AppError({ code: 'VALIDATION', messageKey: 'learning.invalidCompletion', safeMessage: 'Ders işlemi doğrulanamadı.' });
    const key = JSON.stringify([accountId, lessonId]);
    const pending = this.inFlight.get(key);
    if (pending) return pending;
    const operation = this.db.withTransaction(async (tx) => {
      const existing = await this.find(tx, accountId, lessonId);
      if (existing) return existing;
      const collision = await tx.get<{ operation_id: string }>('SELECT operation_id FROM outbox WHERE operation_id = ?', [operationId]);
      if (collision) throw new AppError({ code: 'CONFLICT', messageKey: 'learning.operationConflict', safeMessage: 'Ders işlemi çakıştı.' });
      const saved = await this.outbox.enqueueInTx(tx, { accountId, operationId, entityId: lessonId, kind: 'lesson_complete', payload: { lessonId }, payloadHash: sha256Hex(`lesson_complete:${lessonId}`), revision: 1 });
      return { operationId: saved.operationId, status: saved.status, lastErrorCode: saved.lastErrorCode };
    });
    this.inFlight.set(key, operation);
    try { return await operation; } finally { this.inFlight.delete(key); }
  }
}
