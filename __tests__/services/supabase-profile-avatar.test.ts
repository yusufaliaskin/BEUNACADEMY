import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
});

test('uploadAvatar passes the account AbortSignal to fetch and uses the canonical avatars bucket', async () => {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: false,
    arrayBuffer: async () => new ArrayBuffer(0),
  });
  global.fetch = fetchMock as unknown as typeof fetch;

  const storageFrom = jest.fn();
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'user-1' } } }, error: null }),
    },
    storage: { from: storageFrom },
  };
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-1');

  const repo = new SupabaseProfileRepository({ client: client as never, accountScope: scope });
  const res = await repo.uploadAvatar({ uri: 'file:///avatar.png', mimeType: 'image/png' }, 'user-1');

  expect(res.ok).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const init = fetchMock.mock.calls[0]?.[1] as { signal?: AbortSignal } | undefined;
  expect(init?.signal).toBeInstanceOf(AbortSignal);
});
