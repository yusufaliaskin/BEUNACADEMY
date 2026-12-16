import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { redirectSystemPath } from '@/app/+native-intent';
import {
  PkceReplayTracker,
  validateAuthRedirectUrl,
  validatePkceCallback,
} from '@/services/auth/pkce';

jest.mock('@/config/env', () => {
  const actual = jest.requireActual('@/config/env');
  const state = { expected: false };
  return {
    ...actual,
    // Deliberately divergent so a test can prove the fallback consults the
    // "deployment expects a CAPTCHA" flag, not the "widget can render" flag.
    isTurnstileConfigured: () => false,
    isTurnstileCaptchaExpected: () => state.expected,
    __setCaptchaExpected: (value: boolean) => {
      state.expected = value;
    },
  };
});

const { __setCaptchaExpected } = jest.requireMock('@/config/env') as {
  __setCaptchaExpected: (value: boolean) => void;
};

/** Builds the error shape supabase-js returns for a non-2xx Edge Function response. */
function edgeError(status: number, code: string, message = 'raw upstream body with email@beun.edu.tr') {
  return {
    name: 'FunctionsHttpError',
    message: 'Edge Function returned a non-2xx status code',
    context: { status, json: async () => ({ error: { code, message } }) },
  };
}

const RESET_CALLBACK = 'beunacademy://auth/callback';

function makeRepo(client: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return new SupabaseAuthRepository({
    client: client as unknown as SupabaseClient<Database>,
    ...extra,
  });
}

describe('V24 CAPTCHA token forwarding', () => {
  it('forwards a trimmed captchaToken to signInWithPassword and omits it when blank', async () => {
    const signInWithPassword = jest.fn().mockResolvedValue({
      data: { session: { user: { id: 'u1' } } },
      error: null,
    });
    const repo = makeRepo({ auth: { signInWithPassword } });

    const withToken = await repo.signInWithPassword({
      email: 'student@beun.edu.tr',
      password: 'password123',
      captchaToken: '  tok-signin  ',
    });
    expect(withToken.ok).toBe(true);
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: 'student@beun.edu.tr',
      password: 'password123',
      options: { captchaToken: 'tok-signin' },
    });

    signInWithPassword.mockClear();
    await repo.signInWithPassword({
      email: 'student@beun.edu.tr',
      password: 'password123',
      captchaToken: '   ',
    });
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: 'student@beun.edu.tr',
      password: 'password123',
    });
  });

  it('forwards captchaToken to signUp and resetPasswordForEmail, omitting blank values', async () => {
    const signUp = jest.fn().mockResolvedValue({ data: { session: null }, error: null });
    const resetPasswordForEmail = jest.fn().mockResolvedValue({ error: null });
    const repo = makeRepo(
      { auth: { signUp, resetPasswordForEmail } },
      { accessPolicyMode: 'open_registration' },
    );

    await repo.signUp({
      email: 'new@beun.edu.tr',
      password: 'password123',
      firstName: 'Ada',
      lastName: 'Lovelace',
      acceptTerms: true,
      captchaToken: ' tok-signup ',
    });
    expect(signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ captchaToken: 'tok-signup' }),
      }),
    );

    await repo.requestPasswordReset({
      email: 'new@beun.edu.tr',
      redirectUrl: RESET_CALLBACK,
      captchaToken: ' tok-reset ',
    });
    expect(resetPasswordForEmail).toHaveBeenCalledWith('new@beun.edu.tr', {
      redirectTo: RESET_CALLBACK,
      captchaToken: 'tok-reset',
    });
  });

  it('forwards captchaToken to resend verification email options and omits absent tokens', async () => {
    const resend = jest.fn().mockResolvedValue({ error: null });
    const repo = makeRepo({ auth: { resend } });

    expect((await repo.resendVerificationEmail('student@beun.edu.tr', { captchaToken: ' tok-resend ' })).ok)
      .toBe(true);
    expect(resend).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'signup',
        email: 'student@beun.edu.tr',
        options: expect.objectContaining({ captchaToken: 'tok-resend' }),
      }),
    );

    resend.mockClear();
    await repo.resendVerificationEmail('student@beun.edu.tr');
    expect(resend.mock.calls[0]?.[0]?.options).not.toHaveProperty('captchaToken');

    resend.mockClear();
    await repo.resendVerificationEmail('student@beun.edu.tr', { captchaToken: '  ' });
    expect(resend.mock.calls[0]?.[0]?.options).not.toHaveProperty('captchaToken');
  });

  it('surfaces CAPTCHA failures on password reset instead of returning ok', async () => {
    const resetPasswordForEmail = jest.fn().mockResolvedValue({
      error: {
        code: 'captcha_failed',
        status: 400,
        message: 'captcha protection: request disallowed (captcha_failed)',
      },
    });
    const repo = makeRepo({ auth: { resetPasswordForEmail } });

    const result = await repo.requestPasswordReset({
      email: 'student@beun.edu.tr',
      redirectUrl: RESET_CALLBACK,
      captchaToken: 'expired-token',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.messageKey).toBe('auth.captchaFailed');
      expect(result.error.causeCode).toBe('CAPTCHA_FAILED');
    }
  });

  it('forwards captchaToken to the account-delete Edge Function body with validated JSON keys', async () => {
    const invoke = jest.fn().mockResolvedValue({ data: null, error: null });
    const repo = makeRepo({ auth: {}, functions: { invoke } });

    const result = await repo.deleteAccount({
      confirmationPhrase: '  hesabımı sil  ',
      reauthTokenOrPassword: 'secret-password',
      captchaToken: '  tok-delete  ',
    });

    expect(result).toEqual({ ok: true, data: undefined });
    expect(invoke).toHaveBeenCalledWith('account-delete', {
      body: {
        confirmation: 'hesabımı sil',
        password: 'secret-password',
        captchaToken: 'tok-delete',
      },
    });
  });

  it('omits blank captcha and password values from the account-delete Edge Function body', async () => {
    const invoke = jest.fn().mockResolvedValue({ data: null, error: null });
    const repo = makeRepo({ auth: {}, functions: { invoke } });

    await repo.deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: '   ',
      captchaToken: '   ',
    });

    expect(invoke).toHaveBeenCalledWith('account-delete', {
      body: { confirmation: 'HESABIMI SIL' },
    });
  });

  it('maps account-delete Edge Function errors to AppError without leaking raw messages', async () => {
    const invoke = jest.fn().mockResolvedValue({
      data: null,
      error: { name: 'FunctionsHttpError', context: { status: 403 }, message: 'raw secret body' },
    });
    const repo = makeRepo({ auth: {}, functions: { invoke } });

    const result = await repo.deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: 'secret-password',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('FORBIDDEN');
      expect(result.error.safeMessage).not.toContain('raw secret body');
    }
  });
});

describe('V24 account-delete Edge error contract', () => {
  const deleteViaEdge = async (error: unknown) => {
    const invoke = jest.fn().mockResolvedValue({ data: null, error });
    const repo = makeRepo({ auth: {}, functions: { invoke } });
    return repo.deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: 'secret-password',
      captchaToken: 'tok-delete',
    });
  };

  it.each([
    [422, 'CAPTCHA_REQUIRED'],
    [401, 'CAPTCHA_FAILED'],
  ])('maps Edge HTTP %i %s to the dedicated retryable CAPTCHA error', async (status, code) => {
    const result = await deleteViaEdge(edgeError(status, code));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.messageKey).toBe('auth.captchaFailed');
      expect(result.error.code).toBe('VALIDATION');
      expect(result.error.causeCode).toBe('CAPTCHA_FAILED');
      expect(result.error.retryable).toBe(true);
      expect(result.error.safeMessage).not.toMatch(/beun\.edu\.tr|raw upstream/i);
    }
  });

  it.each([
    [401, 'INVALID_PASSWORD', 'AUTH_REQUIRED'],
    [403, 'MFA_REQUIRED', 'FORBIDDEN'],
    [409, 'ACCOUNT_DELETE_PENDING', 'CONFLICT'],
    [422, 'PASSWORD_REQUIRED', 'VALIDATION'],
    [422, 'CONFIRMATION_MISMATCH', 'VALIDATION'],
    [503, 'CONFIGURATION_ERROR', 'UNKNOWN'],
  ])('maps Edge HTTP %i %s to %s', async (status, code, appCode) => {
    const result = await deleteViaEdge(edgeError(status, code));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(appCode);
      expect(result.error.causeCode).toBe(code);
      expect(result.error.safeMessage).not.toMatch(/beun\.edu\.tr|raw upstream/i);
    }
  });

  it('falls back to status mapping when the Edge error body is unreadable', async () => {
    const result = await deleteViaEdge({
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: { status: 403, json: async () => { throw new Error('body already consumed'); } },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('FORBIDDEN');
      expect(result.error.causeCode).toBe('403');
    }
  });

  it('ignores oversized or shaped body codes instead of trusting them', async () => {
    const result = await deleteViaEdge({
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: { status: 401, json: async () => ({ error: { code: `tok_${'x'.repeat(60)}` } }) },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('AUTH_REQUIRED');
      expect(result.error.causeCode).toBe('401');
    }
  });
});

/**
 * The Edge branch is the production path, so it cannot rely on the deployed function
 * happening to sit in `required` mode. A build that intends a challenge but produced
 * no token (malformed site key, or a challenge the user never solved) must be refused
 * client-side before any request leaves the device.
 */
describe('V24 account-delete Edge branch fails closed without a token', () => {
  const buildEdgeClient = () => {
    const invoke = jest.fn().mockResolvedValue({ data: null, error: null });
    const insert = jest.fn();
    const getSession = jest.fn().mockResolvedValue({ data: { session: null } });
    const signInWithPassword = jest.fn();
    const client = {
      auth: { getSession, signInWithPassword },
      functions: { invoke },
      from: () => ({ insert }),
    };
    return { client, invoke, insert, getSession, signInWithPassword };
  };

  afterEach(() => {
    __setCaptchaExpected(false);
  });

  it('refuses the Edge invocation when a CAPTCHA is expected and no token was solved', async () => {
    __setCaptchaExpected(true);
    const { client, invoke, insert, getSession, signInWithPassword } = buildEdgeClient();

    const result = await makeRepo(client).deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: 'secret-password',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION');
      expect(result.error.messageKey).toBe('auth.captchaFailed');
      expect(result.error.causeCode).toBe('CAPTCHA_REQUIRED');
      expect(result.error.retryable).toBe(true);
      expect(result.error.safeMessage).not.toMatch(/secret-password|HESABIMI|captchaToken/i);
    }
    expect(invoke).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('refuses an Edge invocation whose body carries a blank token', async () => {
    __setCaptchaExpected(true);
    const { client, invoke, insert } = buildEdgeClient();

    const result = await makeRepo(client).deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: 'secret-password',
      captchaToken: '   ',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.causeCode).toBe('CAPTCHA_REQUIRED');
    expect(invoke).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('invokes the Edge Function when a CAPTCHA is expected and a token was solved', async () => {
    __setCaptchaExpected(true);
    const { client, invoke } = buildEdgeClient();

    const result = await makeRepo(client).deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: 'secret-password',
      captchaToken: ' tok-delete ',
    });

    expect(result).toEqual({ ok: true, data: undefined });
    expect(invoke).toHaveBeenCalledWith('account-delete', {
      body: { confirmation: 'HESABIMI SIL', password: 'secret-password', captchaToken: 'tok-delete' },
    });
  });

  /** V23 behaviour: unset key + no CAPTCHA deployed keeps the unchallenged Edge request. */
  it('keeps the unchallenged Edge body byte-identical while no CAPTCHA is deployed', async () => {
    __setCaptchaExpected(false);
    const { client, invoke } = buildEdgeClient();

    const result = await makeRepo(client).deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: 'secret-password',
    });

    expect(result).toEqual({ ok: true, data: undefined });
    expect(invoke).toHaveBeenCalledWith('account-delete', {
      body: { confirmation: 'HESABIMI SIL', password: 'secret-password' },
    });
  });
});

describe('V24 direct deletion fallback cannot bypass a deployed CAPTCHA', () => {
  const buildDirectClient = () => {
    const insert = jest.fn().mockResolvedValue({ error: null });
    const limit = jest.fn().mockResolvedValue({ data: [], error: null });
    const eqType = jest.fn(() => ({ in: () => ({ limit }) }));
    const signInWithPassword = jest.fn().mockResolvedValue({ error: null });
    const client = {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: 'u1', email: 'u@beun.edu.tr', identities: [{ provider: 'email' }] } } },
        }),
        signInWithPassword,
      },
      from: () => ({
        select: () => ({ eq: () => ({ eq: eqType }) }),
        insert,
      }),
    };
    return { client, insert, signInWithPassword };
  };

  afterEach(() => {
    __setCaptchaExpected(false);
  });

  it('refuses the auth repository fallback when CAPTCHA is configured and no token was solved', async () => {
    __setCaptchaExpected(true);
    const { client, insert, signInWithPassword } = buildDirectClient();
    const result = await makeRepo(client).deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: 'secret-password',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('UNKNOWN');
      expect(result.error.causeCode).toBe('DELETE_ACCOUNT_EDGE_UNAVAILABLE');
    }
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  /**
   * A malformed site key drops the widget (isTurnstileConfigured is false in this
   * mock) while the deployment still expects a challenge. The fallback must key off
   * the expectation, otherwise a typo'd env var silently reopens the ungated path.
   */
  it('refuses the fallback for a malformed site key that renders no widget', async () => {
    __setCaptchaExpected(true);
    const { client, insert, signInWithPassword } = buildDirectClient();
    const result = await makeRepo(client).deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: 'secret-password',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.causeCode).toBe('DELETE_ACCOUNT_EDGE_UNAVAILABLE');
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('keeps the legacy fallback working while CAPTCHA is not deployed', async () => {
    __setCaptchaExpected(false);
    const { client, insert, signInWithPassword } = buildDirectClient();
    const result = await makeRepo(client).deleteAccount({
      confirmationPhrase: 'HESABIMI SIL',
      reauthTokenOrPassword: 'secret-password',
    });
    expect(result).toEqual({ ok: true, data: undefined });
    expect(signInWithPassword).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
  });
});

describe('V24 deep-link callback sanitization', () => {
  it('routes hash-only callbacks through expected auth params', () => {
    expect(redirectSystemPath({
      path: 'beunacademy://auth/callback#code=hash_code_1&type=recovery',
      initial: true,
    })).toBe('/callback?code=hash_code_1&type=recovery');
  });

  it('keeps query-only callbacks byte-compatible with the Expo route', () => {
    expect(redirectSystemPath({
      path: 'beunacademy://auth/callback?code=query_code_1&state=s1',
      initial: false,
    })).toBe('/callback?code=query_code_1&state=s1');
  });

  it('merges query and hash params into the allowlisted route order', () => {
    const routed = redirectSystemPath({
      path: 'beunacademy://auth/callback?code=query_code_2&expires_at=999#type=recovery&state=s2',
      initial: true,
    });
    expect(routed).toBe('/callback?code=query_code_2&type=recovery&state=s2&expires_at=999');
  });

  it('drops duplicate allowlisted params instead of picking an attacker-controlled value', () => {
    const duplicateQuery = redirectSystemPath({
      path: 'beunacademy://auth/callback?code=first_code&code=second_code&state=ok',
      initial: true,
    });
    expect(duplicateQuery).toBe('/callback?state=ok');

    const crossSource = redirectSystemPath({
      path: 'beunacademy://auth/callback?code=query_code#code=hash_code&type=recovery',
      initial: true,
    });
    expect(crossSource).toBe('/callback?type=recovery');
  });

  it('strips unknown / open-redirect params from query and hash', () => {
    const routed = redirectSystemPath({
      path: 'beunacademy://auth/callback?code=ok_code&next=https://evil.test&redirect=//evil.test#redirect_to=https://evil.test',
      initial: true,
    });
    expect(routed).toBe('/callback?code=ok_code');
  });

  it('fails safely for malformed auth callbacks and leaves foreign URLs untouched', () => {
    expect(redirectSystemPath({ path: 'beunacademy://auth/callback?code=a b', initial: true }))
      .toBe('beunacademy://auth/callback?code=a b');
    expect(redirectSystemPath({ path: 'https://evil.test/callback?code=stolen', initial: true }))
      .toBe('https://evil.test/callback?code=stolen');
    expect(validateAuthRedirectUrl('https://evil.test/callback?code=stolen').ok).toBe(false);
    expect(redirectSystemPath({ path: 'beunacademy://course/python', initial: false }))
      .toBe('beunacademy://course/python');
    expect(redirectSystemPath({ path: 'beunacademy://auth/callback', initial: true }))
      .toBe('/callback');
  });

  it('does not log callback codes or full URLs while routing', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation(() => {}),
    );
    redirectSystemPath({
      path: 'beunacademy://auth/callback?code=secret_code_value&token_hash=secret_hash#type=recovery',
      initial: true,
    });
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});

describe('V24 PKCE callback hardening', () => {
  it('sanitizes attacker-controlled error callback codes before using them as causeCode', () => {
    const tracker = new PkceReplayTracker();
    const valid = validatePkceCallback(`${RESET_CALLBACK}?error=access_denied`, tracker);
    expect(valid.ok).toBe(false);
    if (!valid.ok) expect(valid.error.causeCode).toBe('access_denied');

    const result = validatePkceCallback(
      `${RESET_CALLBACK}?error=${encodeURIComponent('access_denied_<script>'.slice(0, 64))}`,
      tracker,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('AUTH_REQUIRED');
      expect(result.error.causeCode).toBe('AUTH_CALLBACK_ERROR');
    }

    const oversized = validatePkceCallback(
      `${RESET_CALLBACK}?error=${'e'.repeat(120)}`,
      tracker,
    );
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.error.causeCode).toBe('AUTH_CALLBACK_ERROR');
    }
  });

  it('rejects missing params, duplicate code, and error-combined codes', () => {
    const tracker = new PkceReplayTracker();
    expect(validatePkceCallback(RESET_CALLBACK, tracker).ok).toBe(false);
    expect(validatePkceCallback(`${RESET_CALLBACK}?code=a_code_1&code=a_code_2`, tracker).ok).toBe(false);
    expect(validatePkceCallback(`${RESET_CALLBACK}?code=a_code_3&error=denied`, tracker).ok).toBe(false);
  });

  it('maps a cold-install code callback without a stored verifier to a safe error', async () => {
    const exchangeCodeForSession = jest.fn().mockResolvedValue({
      data: { session: null },
      error: {
        code: 'flow_state_not_found',
        status: 400,
        message: 'invalid flow state, no valid flow state found',
      },
    });
    const repo = makeRepo({ auth: { exchangeCodeForSession } });

    const result = await repo.exchangeAuthCode(`${RESET_CALLBACK}?code=cold_install_code_1`);

    expect(exchangeCodeForSession).toHaveBeenCalledWith('cold_install_code_1');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('AUTH_REQUIRED');
      expect(result.error.messageKey).toBe('auth.callbackInvalid');
      expect(result.error.safeMessage).not.toContain('flow state');
    }
  });
});
