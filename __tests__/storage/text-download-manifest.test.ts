import { AccountScopeManager } from '@/services/auth/accountScope';
import { sha256Utf8Hex } from '@/storage/beun/beunSecurity';
import { TextDownloadManifestService } from '@/features/downloads/data/textDownloadManifest';

const snapshot = () => ({ schemaVersion: 1, accountId: 'a', scope: { kind: 'lesson', id: 'l' }, limitations: { quiz: 'not_included', media: 'not_included', references: 'text_only_not_fetched' }, course: { id: 'c', slug: 'course', title: 'Course', content_version: 1 }, modules: [{ id: 'm', course_id: 'c', name: 'Module', position: 1, lessons: [{ id: 'l', module_id: 'm', title: 'Lesson', type: 'reading', position: 1, completion_rule: 'view', blocks: [{ id: 'b', type: 'paragraph', position: 1, payload: { text: 'Merhaba' } }] }] }] });
function makeService(payload: unknown) {
  const scope = new AccountScopeManager(); scope.transitionAccount('a');
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } }, error: null }) }, rpc: () => ({ abortSignal: async () => ({ data: payload, error: null }) }) };
  return { scope, service: new TextDownloadManifestService({ client: client as never, accountScope: scope }) };
}
function response(value: unknown) { const raw = JSON.stringify(value); return { snapshot: raw, sha256: sha256Utf8Hex(raw) }; }
const input = { courseId: 'c', scope: { kind: 'lesson' as const, id: 'l' }, expectedContentVersion: 1 };

test('accepts authenticated account, course, scope and exact UTF-8 digest', async () => {
  const { service } = makeService(response(snapshot()));
  const result = await service.fetchVerifiedTextManifest(input);
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.data.manifest.limitations.quiz).toBe('not_included');
});

test('rejects tampered digest, wrong account, parent and unsupported blocks', async () => {
  const wrongHash = response(snapshot()); wrongHash.sha256 = '0'.repeat(64);
  const badAccount = snapshot(); badAccount.accountId = 'b';
  const badParent = snapshot(); badParent.modules[0]!.course_id = 'other';
  const badBlock = snapshot(); badBlock.modules[0]!.lessons[0]!.blocks[0]!.type = 'video';
  for (const payload of [wrongHash, response(badAccount), response(badParent), response(badBlock)]) {
    const result = await makeService(payload).service.fetchVerifiedTextManifest(input);
    expect(result.ok).toBe(false);
  }
});


test('rejects duplicate identifiers, version mismatch, oversized UTF-8, and wrong scope', async () => {
  const duplicate = snapshot(); duplicate.modules[0]!.lessons[0]!.blocks.push({ ...duplicate.modules[0]!.lessons[0]!.blocks[0]! });
  const oversized = snapshot(); oversized.modules[0]!.lessons[0]!.blocks[0]!.payload.text = 'ğ'.repeat(3 * 1024 * 1024);
  for (const payload of [response(duplicate), response(oversized)]) {
    expect((await makeService(payload).service.fetchVerifiedTextManifest(input)).ok).toBe(false);
  }
  expect((await makeService(response(snapshot())).service.fetchVerifiedTextManifest({ ...input, expectedContentVersion: 2 })).ok).toBe(false);
  expect((await makeService(response(snapshot())).service.fetchVerifiedTextManifest({ ...input, scope: { kind: 'lesson', id: 'other' } })).ok).toBe(false);
});

test('does not return an in-flight snapshot after account switch', async () => {
  let finish!: (v: unknown) => void;
  const scope = new AccountScopeManager(); scope.transitionAccount('a');
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } }, error: null }) }, rpc: () => ({ abortSignal: () => new Promise((resolve) => { finish = resolve; }) }) };
  const service = new TextDownloadManifestService({ client: client as never, accountScope: scope });
  const pending = service.fetchVerifiedTextManifest(input);
  await Promise.resolve(); await Promise.resolve();
  scope.transitionAccount('b'); finish({ data: response(snapshot()), error: null });
  const result = await pending;
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.causeCode).toBe('ABORT_ERR');
});

test('missing RPC fails and text references are never fetched', async () => {
  const scope = new AccountScopeManager(); scope.transitionAccount('a');
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } }, error: null }) }, rpc: () => ({ abortSignal: async () => ({ data: null, error: { code: 'PGRST202', message: 'missing function' } }) }) };
  expect((await new TextDownloadManifestService({ client: client as never, accountScope: scope }).fetchVerifiedTextManifest(input)).ok).toBe(false);
  const fetchSpy = jest.spyOn(globalThis, 'fetch');
  const content = snapshot(); content.modules[0]!.lessons[0]!.blocks[0]!.payload.text = 'https://example.org/resource';
  expect((await makeService(response(content)).service.fetchVerifiedTextManifest(input)).ok).toBe(true);
  expect(fetchSpy).not.toHaveBeenCalled(); fetchSpy.mockRestore();
});
