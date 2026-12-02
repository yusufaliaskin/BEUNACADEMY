import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore, NodeSqliteDriver, runMigrations } from '@/storage';
import { SqliteOutboxRepository } from '@/sync';
import { queueNoteMutation } from '@/storage/sqlite/noteMutationQueue';

test('note and outbox persist together, and a failed enqueue rolls both back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-note-'));
  const db = await NodeSqliteDriver.open(path.join(dir, 'a.db'));
  try {
    await runMigrations(db);
    const store = new LocalStore({ accountDb: db, publicDb: db, accountId: 'a' });
    const outbox = new SqliteOutboxRepository(db);
    const note = { id: 'n', profileId: 'a', lessonId: 'l', body: 'not', revision: 1, deletedAt: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
    const operation = { accountId: 'a', operationId: 'op', entityId: 'n', kind: 'note_upsert' as const, payload: { noteId: 'n', lessonId: 'l', body: 'not', expectedRevision: 0 }, payloadHash: 'hash', revision: 1 };
    await expect(queueNoteMutation({ db, store, outbox, accountId: 'a', note, operation })).resolves.toBeUndefined();
    expect((await store.getNoteLocal('n'))?.body).toBe('not');
    expect((await outbox.getStatusSnapshot('a')).ok).toBe(true);
    await expect(queueNoteMutation({ db, store, outbox, accountId: 'a', note: { ...note, id: 'n2' }, operation: { ...operation, operationId: 'op2', entityId: 'n2', payload: { password: 'forbidden' } } })).rejects.toThrow();
    expect(await store.getNoteLocal('n2')).toBeNull();
    const writeFailure = jest.spyOn(store, 'upsertNoteInTx').mockRejectedValueOnce(new Error('disk full'));
    await expect(queueNoteMutation({ db, store, outbox, accountId: 'a', note: { ...note, id: 'n3' }, operation: { ...operation, operationId: 'op3', entityId: 'n3' } })).rejects.toThrow('disk full');
    expect(await db.get('SELECT operation_id FROM outbox WHERE operation_id = ?', ['op3'])).toBeNull();
    writeFailure.mockRestore();
    await expect(queueNoteMutation({ db, store, outbox, accountId: 'b', note, operation })).rejects.toThrow();
  } finally { await db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('queued edits and tombstones survive reopening with ordered dependencies', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-note-restart-'));
  const file = path.join(dir, 'a.db');
  let db = await NodeSqliteDriver.open(file);
  try {
    await runMigrations(db);
    let store = new LocalStore({ accountDb: db, publicDb: db, accountId: 'a' });
    let outbox = new SqliteOutboxRepository(db);
    const note = { id: 'n', profileId: 'a', lessonId: 'l', body: 'saved', revision: 1, deletedAt: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
    const operation = { accountId: 'a', operationId: 'create', entityId: 'n', kind: 'note_upsert' as const, payload: { noteId: 'n' }, payloadHash: 'hash1', revision: 1 };
    await queueNoteMutation({ db, store, outbox, accountId: 'a', note, operation });
    await queueNoteMutation({ db, store, outbox, accountId: 'a', note: { ...note, body: 'edited', revision: 2 }, operation: { ...operation, operationId: 'edit', payloadHash: 'hash2', revision: 2 } });
    await db.close();
    db = await NodeSqliteDriver.open(file);
    store = new LocalStore({ accountDb: db, publicDb: db, accountId: 'a' });
    outbox = new SqliteOutboxRepository(db);
    expect((await store.listNotesLocal('l'))[0]?.body).toBe('edited');
    expect(await db.get('SELECT depends_on_operation_id FROM outbox WHERE operation_id = ?', ['edit'])).toEqual({ depends_on_operation_id: 'create' });
    await queueNoteMutation({ db, store, outbox, accountId: 'a', note: { ...note, body: 'edited', revision: 3, deletedAt: '2026-01-02T00:00:00Z' }, operation: { ...operation, operationId: 'delete', kind: 'note_delete', payloadHash: 'hash3', revision: 3 } });
    expect(await store.listNotesLocal('l')).toHaveLength(0);
    expect(await db.get('SELECT depends_on_operation_id FROM outbox WHERE operation_id = ?', ['delete'])).toEqual({ depends_on_operation_id: 'edit' });
    const other = new LocalStore({ accountDb: db, publicDb: db, accountId: 'b' });
    expect(await other.getNoteLocal('n')).toBeNull();
  } finally { await db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('reconnect overlays pending local edits and tombstones over older server notes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-note-merge-'));
  const db = await NodeSqliteDriver.open(path.join(dir, 'a.db'));
  try {
    await runMigrations(db);
    const store = new LocalStore({ accountDb: db, publicDb: db, accountId: 'a' });
    const outbox = new SqliteOutboxRepository(db);
    const original = { id: 'n', profileId: 'a', lessonId: 'l', body: 'server', revision: 1, deletedAt: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
    await store.upsertNoteLocal(original);
    const op = { accountId: 'a', operationId: 'edit', entityId: 'n', kind: 'note_upsert' as const, payload: { noteId: 'n' }, payloadHash: 'h1', revision: 2 };
    await queueNoteMutation({ db, store, outbox, accountId: 'a', note: { ...original, body: 'local', revision: 2 }, operation: op });
    expect((await store.mergeServerNotes('l', [original]))[0]?.body).toBe('local');
    expect((await store.getNoteLocal('n'))?.body).toBe('local');
    await queueNoteMutation({ db, store, outbox, accountId: 'a', note: { ...original, body: 'local', revision: 3, deletedAt: '2026-01-02T00:00:00Z' }, operation: { ...op, operationId: 'del', kind: 'note_delete', payloadHash: 'h2', revision: 3 } });
    expect(await store.mergeServerNotes('l', [original])).toEqual([]);
    expect((await store.getNoteLocal('n'))?.deletedAt).not.toBeNull();
  } finally { await db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
