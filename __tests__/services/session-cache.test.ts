import type { AuthSession } from '@/contracts';
import {
  __setSessionCacheStoreForTests,
  clearCachedSession,
  readCachedSession,
  writeCachedSession,
} from '@/services/auth/sessionCache';

const mockStore = new Map<string, string>();

const session: AuthSession = {
  user: {
    id: 'user-1',
    email: 'student@beun.edu.tr',
    emailConfirmedAt: '2026-01-01T00:00:00Z',
    createdAt: '2025-01-01T00:00:00Z',
    providers: ['email'],
  },
  expiresAtUnixSeconds: 4102444800,
  isOfflineCached: false,
};

describe('session cache', () => {
  beforeAll(() => {
    __setSessionCacheStoreForTests({
      read: async () => mockStore.get('session') ?? null,
      write: async (value) => {
        mockStore.set('session', value);
      },
      remove: async () => {
        mockStore.delete('session');
      },
    });
  });

  afterAll(() => {
    __setSessionCacheStoreForTests(null);
  });

  beforeEach(() => {
    mockStore.clear();
  });

  it('round-trips a non-secret identity snapshot', async () => {
    await writeCachedSession(session, 123);

    const restored = await readCachedSession();

    expect(restored).toEqual({ ...session, isOfflineCached: true });
    const serialized = [...mockStore.values()].join('');
    expect(serialized).not.toMatch(/access_token|refresh_token|password/i);
    expect(serialized).toContain('user-1');
  });

  it('clears the snapshot on logout', async () => {
    await writeCachedSession(session);
    await clearCachedSession();

    expect(await readCachedSession()).toBeNull();
  });

  it('ignores corrupt or incomplete snapshots', async () => {
    mockStore.set('session', '{not-json');
    expect(await readCachedSession()).toBeNull();

    mockStore.set('session', JSON.stringify({ user: { id: 'x' } }));
    expect(await readCachedSession()).toBeNull();

    mockStore.set('session', JSON.stringify({ user: { id: 'x', providers: [] } }));
    expect(await readCachedSession()).toBeNull();
  });

  it('defaults optional profile fields to null', async () => {
    mockStore.set(
      'session',
      JSON.stringify({
        user: { id: 'x', email: null, providers: ['email'] },
        expiresAtUnixSeconds: 42,
      }),
    );

    const restored = await readCachedSession();
    expect(restored?.user.id).toBe('x');
    expect(restored?.user.emailConfirmedAt).toBeNull();
    expect(restored?.user.createdAt).toBeNull();
  });
});
