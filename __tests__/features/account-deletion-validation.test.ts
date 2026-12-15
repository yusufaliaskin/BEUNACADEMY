import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';

const getSession = jest.fn();
const signInWithPassword = jest.fn();
const insert = jest.fn();
const limit = jest.fn();
const inFilter = jest.fn(() => ({ limit }));
const eqType = jest.fn(() => ({ in: inFilter }));
const eqUser = jest.fn(() => ({ eq: eqType }));
const select = jest.fn(() => ({ eq: eqUser }));

const client = {
  auth: { getSession, signInWithPassword },
  from: () => ({ select, insert }),
};

const repo = () => new SupabaseAuthRepository({ client: client as never });

beforeEach(() => {
  getSession.mockReset().mockResolvedValue({
    data: { session: { user: { id: 'u1', email: 'u@beun.edu.tr', identities: [{ provider: 'email' }] } } },
  });
  signInWithPassword.mockReset().mockResolvedValue({ error: null });
  limit.mockReset().mockResolvedValue({ data: [], error: null });
  insert.mockReset().mockResolvedValue({ error: null });
});

test.each(['', '   ', 'anything', 'DELETE'])(
  'rejects invalid confirmation phrase %j with VALIDATION before calling Supabase',
  async (phrase) => {
    const res = await repo().deleteAccount({ confirmationPhrase: phrase, reauthTokenOrPassword: 'pw' });
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toMatchObject({
      code: 'VALIDATION',
      messageKey: 'auth.deleteConfirmationRequired',
      causeCode: 'DELETE_ACCOUNT_VALIDATION',
    });
    expect(getSession).not.toHaveBeenCalled();
  },
);

test.each(['HESABIMI SIL', 'hesabımı sil', '  Hesabımı Sil  '])(
  'accepts normalized confirmation phrase %j and creates request when none is pending',
  async (phrase) => {
    const res = await repo().deleteAccount({ confirmationPhrase: phrase, reauthTokenOrPassword: 'secret' });
    expect(res).toEqual({ ok: true, data: undefined });
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'u@beun.edu.tr', password: 'secret' });
    expect(insert).toHaveBeenCalledTimes(1);
  },
);

test('dedupes when a pending or in_review deletion request already exists', async () => {
  limit.mockResolvedValue({ data: [{ id: 'req-1', status: 'pending' }], error: null });
  const res = await repo().deleteAccount({ confirmationPhrase: 'HESABIMI SIL', reauthTokenOrPassword: 'secret' });
  expect(res.ok).toBe(false);
  expect(!res.ok && res.error).toMatchObject({
    code: 'CONFLICT',
    messageKey: 'auth.deleteRequestAlreadyPending',
    causeCode: 'DELETE_ACCOUNT_PENDING_EXISTS',
  });
  expect(insert).not.toHaveBeenCalled();
});

test('allows OAuth-only account without password and still enforces dedupe', async () => {
  getSession.mockResolvedValue({
    data: { session: { user: { id: 'u2', email: 'oauth@beun.edu.tr', identities: [{ provider: 'google' }] } } },
  });
  const res = await repo().deleteAccount({ confirmationPhrase: 'HESABIMI SIL', reauthTokenOrPassword: '' });
  expect(res).toEqual({ ok: true, data: undefined });
  expect(signInWithPassword).not.toHaveBeenCalled();
  expect(insert).toHaveBeenCalledTimes(1);
});

test('blocks deletion request when verified MFA factor requires AAL2 step-up', async () => {
  getSession.mockResolvedValue({
    data: {
      session: {
        user: {
          id: 'u3',
          email: 'mfa@beun.edu.tr',
          identities: [{ provider: 'email' }],
          factors: [{ status: 'verified' }],
        },
      },
    },
  });
  const mfaClient = {
    auth: {
      getSession,
      signInWithPassword,
      mfa: {
        getAuthenticatorAssuranceLevel: jest.fn().mockResolvedValue({
          data: { currentLevel: 'aal1', nextLevel: 'aal2' },
        }),
      },
    },
    from: () => ({ select, insert }),
  };
  const res = await new SupabaseAuthRepository({ client: mfaClient as never }).deleteAccount({
    confirmationPhrase: 'HESABIMI SİL',
    reauthTokenOrPassword: 'secret',
  });
  expect(res.ok).toBe(false);
  expect(!res.ok && res.error).toMatchObject({
    code: 'FORBIDDEN',
    causeCode: 'DELETE_ACCOUNT_MFA_REQUIRED',
  });
  expect(insert).not.toHaveBeenCalled();
});
