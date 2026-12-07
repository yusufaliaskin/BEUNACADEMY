import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { clearCachedSession } from '@/services/auth/sessionCache';
import { clearWidgetsForSignedOut } from '@/services/device/widgetSync';
import { revokePushRegistration } from '@/services/device/pushRegistration';

jest.mock('@/services/auth/sessionCache', () => ({
  readCachedSession: jest.fn(),
  writeCachedSession: jest.fn(async () => undefined),
  clearCachedSession: jest.fn(async () => undefined),
}));

jest.mock('@/services/device/widgetSync', () => ({
  clearWidgetsForSignedOut: jest.fn(),
}));

jest.mock('@/services/device/pushRegistration', () => ({
  revokePushRegistration: jest.fn(async () => undefined),
}));

const mockClearWidgets = clearWidgetsForSignedOut as jest.MockedFunction<typeof clearWidgetsForSignedOut>;
const mockRevokePush = revokePushRegistration as jest.MockedFunction<typeof revokePushRegistration>;
const mockClearCachedSession = clearCachedSession as jest.MockedFunction<typeof clearCachedSession>;

function makeRepo(signOutImpl?: jest.Mock) {
  const signOut = signOutImpl ?? jest.fn(async () => ({ error: null }));
  const client = {
    auth: {
      signOut,
    },
  } as unknown as SupabaseClient<Database>;
  const repo = new SupabaseAuthRepository({
    client,
    accountScope: new AccountScopeManager(),
  });
  return { repo, signOut };
}

describe('SupabaseAuthRepository signOut widget isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('invokes clearWidgetsForSignedOut alongside revokePushRegistration on signOut', async () => {
    const { repo } = makeRepo();

    const result = await repo.signOut();

    expect(result.ok).toBe(true);
    expect(mockRevokePush).toHaveBeenCalledTimes(1);
    expect(mockClearCachedSession).toHaveBeenCalledTimes(1);
    expect(mockClearWidgets).toHaveBeenCalledTimes(1);
  });

  it('still invokes clearWidgetsForSignedOut when Supabase signOut returns an error', async () => {
    const signOut = jest.fn(async () => ({
      error: { message: 'Network request failed', status: 503 },
    }));
    const { repo } = makeRepo(signOut);

    const result = await repo.signOut();

    expect(result.ok).toBe(false);
    expect(mockClearCachedSession).toHaveBeenCalledTimes(1);
    expect(mockClearWidgets).toHaveBeenCalledTimes(1);
  });

  it('still invokes clearWidgetsForSignedOut when revokePushRegistration or auth.signOut throws', async () => {
    mockRevokePush.mockRejectedValueOnce(new Error('push revoke failed'));
    const signOut = jest.fn(async () => {
      throw new Error('unexpected signout exception');
    });
    const { repo } = makeRepo(signOut);

    const result = await repo.signOut();

    expect(result.ok).toBe(false);
    expect(mockClearCachedSession).toHaveBeenCalledTimes(1);
    expect(mockClearWidgets).toHaveBeenCalledTimes(1);
  });

  it('does not fail signOut if clearWidgetsForSignedOut throws', async () => {
    mockClearWidgets.mockImplementationOnce(() => {
      throw new Error('native widget bridge failure');
    });
    const { repo } = makeRepo();

    const result = await repo.signOut();

    expect(result.ok).toBe(true);
    expect(mockClearWidgets).toHaveBeenCalledTimes(1);
  });
});
