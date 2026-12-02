import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { NodeSqliteDriver, runMigrations } from '@/storage';
import { NodeFileSystemAdapter } from '@/storage/filesystem/fileSystemAdapter';
import { BeunSandbox } from '@/storage/filesystem/beunSandbox';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { sha256BytesHex, sha256Utf8Hex } from '@/storage/beun/beunSecurity';
import { TextDownloadManifestService } from '@/features/downloads/data/textDownloadManifest';
import { ScopedTextPackageStore } from '@/storage/beun/scopedTextPackageStore';
import { zipSync, strToU8 } from 'fflate';

test('authenticated scopes coexist, survive restart, reject corruption and leave v1 index intact', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-zip-')); const file = path.join(dir, 'account.db');
  let db = await NodeSqliteDriver.open(file);
  try {
    await runMigrations(db);
    const scope = new AccountScopeManager(); scope.transitionAccount('a');
    let blockText = 'Gerçek kaynak';
    let contentVersion = 1;
    const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } }, error: null }) }, rpc: (_: string, args: { p_scope: string; p_scope_id: string }) => ({ abortSignal: async () => {
      const lessonId = args.p_scope_id === 'l2' ? 'l2' : 'l1';
      const snapshot = JSON.stringify({ schemaVersion: 1, accountId: 'a', scope: { kind: args.p_scope, id: args.p_scope_id }, limitations: { quiz: 'not_included', media: 'not_included', references: 'text_only_not_fetched' }, course: { id: 'c', slug: 'course', title: 'Kurs', content_version: contentVersion }, modules: [{ id: 'm', course_id: 'c', name: 'M', position: 1, lessons: [{ id: lessonId, module_id: 'm', title: 'D', type: 'reading', position: 1, completion_rule: 'view', blocks: [{ id: 'b', type: 'paragraph', position: 1, payload: { text: blockText } }] }] }] });
      return { data: { snapshot, sha256: sha256Utf8Hex(snapshot) }, error: null };
    } }) };
    const manifest = new TextDownloadManifestService({ accountScope: scope, client: client as never });
    const sandbox = new BeunSandbox(new NodeFileSystemAdapter({ documentRootUri: path.join(dir, 'doc'), cacheRootUri: path.join(dir, 'cache') }));
    let store = new ScopedTextPackageStore({ accountScope: scope, manifestService: manifest, sandbox, getAccountDb: async (id) => id === 'a' ? db : null });
    await db.run(`INSERT INTO beun_packages (account_id,course_id,package_id,course_slug,title,content_version,file_name,local_uri,manifest_uri,total_bytes,lesson_count,manifest_sha256,requires_enrollment,state,installed_at,last_accessed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ['a','c','legacy','course','Kurs',1,'old.beun','legacy-path','legacy-manifest',1,1,'old-hash',1,'READY','now','now']);
    const v1Before = await db.get('SELECT * FROM beun_packages WHERE package_id = ?', ['legacy']);
    const one = await store.install({ courseId: 'c', scope: { kind: 'lesson', id: 'l1' }, expectedContentVersion: 1 });
    const two = await store.install({ courseId: 'c', scope: { kind: 'lesson', id: 'l2' }, expectedContentVersion: 1 });
    expect(one.ok && two.ok).toBe(true); if (!one.ok || !two.ok) return;
    expect(one.data.localUri).not.toBe(two.data.localUri); expect(fs.readFileSync(one.data.localUri).subarray(0, 2).toString()).toBe('PK');
    expect(await db.get('SELECT * FROM beun_packages WHERE package_id = ?', ['legacy'])).toEqual(v1Before);
    expect((await store.open({ courseId: 'c', scope: { kind: 'lesson', id: 'l2' }, expectedContentVersion: 1 })).ok).toBe(true);
    expect((await store.open({ courseId: 'c', scope: { kind: 'lesson', id: 'l1' }, expectedContentVersion: 2 })).ok).toBe(false);
    expect((await store.install({ courseId: 'c', scope: { kind: 'lesson', id: 'l1' }, expectedContentVersion: 2 })).ok).toBe(false);
    blockText = 'Yeni kaynak';
    const failure = jest.spyOn(db, 'withTransaction').mockRejectedValueOnce(new Error('disk failure'));
    expect((await store.install({ courseId: 'c', scope: { kind: 'lesson', id: 'l1' }, expectedContentVersion: 1 })).ok).toBe(false);
    failure.mockRestore();
    expect((await store.open({ courseId: 'c', scope: { kind: 'lesson', id: 'l1' }, expectedContentVersion: 1 })).ok).toBe(true);
    const savedRow = await db.get<{ file_name: string; archive_sha256: string; archive_bytes: number }>('SELECT file_name, archive_sha256, archive_bytes FROM scoped_text_packages WHERE account_id = ? AND scope_id = ?', ['a', 'l1']);
    const forged = zipSync({ 'manifest.json': strToU8('{}'), 'content/snapshot.json': strToU8('{}'), '../escape': strToU8('x') }, { level: 0 });
    const forgedHash = sha256BytesHex(forged);
    const forgedName = savedRow!.file_name.replace(savedRow!.archive_sha256, forgedHash);
    fs.writeFileSync(path.join(path.dirname(one.data.localUri), forgedName), forged);
    await db.run('UPDATE scoped_text_packages SET file_name = ?, archive_sha256 = ?, archive_bytes = ? WHERE account_id = ? AND scope_id = ?', [forgedName, forgedHash, forged.length, 'a', 'l1']);
    expect((await store.open({ courseId: 'c', scope: { kind: 'lesson', id: 'l1' }, expectedContentVersion: 1 })).ok).toBe(false);
    contentVersion = 2;
    expect((await store.install({ courseId: 'c', scope: { kind: 'lesson', id: 'l2' }, expectedContentVersion: 2 })).ok).toBe(true);
    contentVersion = 1;
    expect((await store.install({ courseId: 'c', scope: { kind: 'lesson', id: 'l2' }, expectedContentVersion: 1 })).ok).toBe(false);
    expect((await store.open({ courseId: 'c', scope: { kind: 'lesson', id: 'l2' }, expectedContentVersion: 2 })).ok).toBe(true);
    await db.run('UPDATE scoped_text_packages SET file_name = ?, archive_sha256 = ?, archive_bytes = ? WHERE account_id = ? AND scope_id = ?', [savedRow!.file_name, savedRow!.archive_sha256, savedRow!.archive_bytes, 'a', 'l1']);
    await db.close(); db = await NodeSqliteDriver.open(file);
    store = new ScopedTextPackageStore({ accountScope: scope, manifestService: manifest, sandbox, getAccountDb: async (id) => id === 'a' ? db : null });
    expect((await store.open({ courseId: 'c', scope: { kind: 'lesson', id: 'l1' }, expectedContentVersion: 1 })).ok).toBe(true);
    const damaged = fs.readFileSync(one.data.localUri); damaged[20] = damaged[20]! ^ 1; fs.writeFileSync(one.data.localUri, damaged);
    expect((await store.open({ courseId: 'c', scope: { kind: 'lesson', id: 'l1' }, expectedContentVersion: 1 })).ok).toBe(false);
    const originalTransaction = db.withTransaction.bind(db);
    const switchAfterCommit = jest.spyOn(db, 'withTransaction').mockImplementation(async (fn) => {
      const result = await originalTransaction(fn); scope.transitionAccount('b'); return result;
    });
    contentVersion = 2; blockText = 'İşlem sonrası hesap değişti';
    expect((await store.install({ courseId: 'c', scope: { kind: 'lesson', id: 'l2' }, expectedContentVersion: 2 })).ok).toBe(false);
    switchAfterCommit.mockRestore();
    expect((await store.open({ courseId: 'c', scope: { kind: 'lesson', id: 'l2' }, expectedContentVersion: 2 })).ok).toBe(false);
  } finally { await db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
