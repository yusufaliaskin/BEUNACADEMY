jest.mock('@/services/auth/sessionCache', () => ({
  readCachedSession: jest.fn(),
  writeCachedSession: jest.fn(async () => undefined),
  clearCachedSession: jest.fn(async () => undefined),
}));

import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthSession } from '@/contracts';
import type { Database } from '@/data/supabase/database.types';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';
import {
  clearCachedSession,
  readCachedSession,
  writeCachedSession,
} from '@/services/auth/sessionCache';

const readCached = readCachedSession as jest.MockedFunction<typeof readCachedSession>;
const writeCached = writeCachedSession as jest.MockedFunction<typeof writeCachedSession>;
const clearCached = clearCachedSession as jest.MockedFunction<typeof clearCachedSession>;

function rawSession(expiresAt: number, userId = 'user-1') {
  return {
    access_token: 'secret-access-token',
    refresh_token: 'secret-refresh-token',
    expires_at: expiresAt,
    user: {
      id: userId,
      email: 'student@beun.edu.tr',
      email_confirmed_at: null,
      created_at: '2025-01-01T00:00:00Z',
      identities: [{ provider: 'email' }],
    },
  };
}

const offlineSession: AuthSession = {
  user: {
    id: 'cached-user',
    email: 'student@beun.edu.tr',
    emailConfirmedAt: null,
    createdAt: null,
    providers: ['email'],
  },
  expiresAtUnixSeconds: 1,
  isOfflineCached: true,
};

function makeRepo(overrides: {
  getSession?: jest.Mock;
  refreshSession?: jest.Mock;
}) {
  const client = {
    auth: {
      getSession: overrides.getSession ?? jest.fn(),
      refreshSession: overrides.refreshSession ?? jest.fn(),
    },
  } as unknown as SupabaseClient<Database>;
  const repo = new SupabaseAuthRepository({
    client,
    accountScope: new AccountScopeManager(),
    queryClient: undefined,
  });
  return { repo, client };
}

describe('SupabaseAuthRepository session restore', () => {
  const now = Math.floor(Date.now() / 1000);

  beforeEach(() => {
    jest.clearAllMocks();
    readCached.mockResolvedValue(null);
  });

  it('returns a valid persisted session without refreshing and caches the identity', async () => {
    const getSession = jest.fn(async () => ({ data: { session: rawSession(now + 3600) }, error: null }));
    const { repo } = makeRepo({ getSession });

    const result = await repo.getSessionSnapshot();

    expect(result.ok && result.data?.user.id).toBe('user-1');
    expect(writeCached).toHaveBeenCalledWith(
      expect.objectContaining({ user: expect.objectContaining({ id: 'user-1' }) }),
    );
    expect(JSON.stringify(writeCached.mock.calls[0]?.[0])).not.toContain('secret-access-token');
  });

  it('refreshes a near-expiry token and persists the rotated session', async () => {
    const getSession = jest.fn(async () => ({ data: { session: rawSession(now - 10) }, error: null }));
    const refreshSession = jest.fn(async () => ({
      data: { session: rawSession(now + 7200, 'user-2') },
      error: null,
    }));
    const { repo } = makeRepo({ getSession, refreshSession });

    const result = await repo.getSessionSnapshot();

    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(result.ok && result.data?.user.id).toBe('user-2');
    expect(result.ok && result.data?.isOfflineCached).toBeFalsy();
  });

  it('keeps an offline-restored identity when refresh fails on the network', async () => {
    const getSession = jest.fn(async () => ({ data: { session: rawSession(now - 10) }, error: null }));
    const refreshSession = jest.fn(async () => ({
      data: { session: null },
      error: new TypeError('Network request failed'),
    }));
    readCached.mockResolvedValue(offlineSession);
    const { repo } = makeRepo({ getSession, refreshSession });

    const result = await repo.getSessionSnapshot();

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual(offlineSession);
      expect(result.data?.isOfflineCached).toBe(true);
    }
    expect(clearCached).not.toHaveBeenCalled();
  });

  it('clears the identity when the refresh token is really revoked', async () => {
    const getSession = jest.fn(async () => ({ data: { session: rawSession(now - 10) }, error: null }));
    const refreshSession = jest.fn(async () => ({
      data: { session: null },
      error: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' },
    }));
    const { repo } = makeRepo({ getSession, refreshSession });

    const result = await repo.getSessionSnapshot();

    expect(result.ok && result.data).toBeNull();
    expect(clearCached).toHaveBeenCalled();
  });

  it('falls back to the cached identity when storage access itself fails', async () => {
    const getSession = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    readCached.mockResolvedValue(offlineSession);
    const { repo } = makeRepo({ getSession });

    const result = await repo.getSessionSnapshot();

    expect(result.ok && result.data).toEqual(offlineSession);
  });

  it('treats a missing session as signed out and clears residue', async () => {
    const getSession = jest.fn(async () => ({ data: { session: null }, error: null }));
    const { repo } = makeRepo({ getSession });

    const result = await repo.getSessionSnapshot();

    expect(result.ok && result.data).toBeNull();
    expect(clearCached).toHaveBeenCalled();
  });
});
