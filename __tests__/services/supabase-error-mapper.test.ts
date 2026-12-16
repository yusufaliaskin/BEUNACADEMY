import { AppError } from '@/contracts/errors';
import {
  describeEdgeFunctionError,
  generateCorrelationId,
  logSafeError,
  mapSupabaseError,
  normalizeAuthError,
  type SafeErrorLogEntry,
} from '@/services/supabase/errorMapper';

describe('mapSupabaseError — Postgres/PostgREST contract', () => {
  it('maps RLS denials (42501) to FORBIDDEN', () => {
    const error = mapSupabaseError({
      code: '42501',
      message: 'new row violates row-level security policy for table "enrollments"',
    });

    expect(error.code).toBe('FORBIDDEN');
    expect(error.messageKey).toBe('error.forbidden');
    expect(error.causeCode).toBe('42501');
    expect(error.retryable).toBe(false);
  });

  it('maps PGRST116 (zero/multiple rows) to NOT_FOUND', () => {
    const error = mapSupabaseError({
      code: 'PGRST116',
      message: 'JSON object requested, multiple (or no) rows returned',
      status: 406,
    });

    expect(error.code).toBe('NOT_FOUND');
    expect(error.causeCode).toBe('PGRST116');
  });

  it('maps unique violations (23505) to CONFLICT', () => {
    const error = mapSupabaseError({
      code: '23505',
      message: 'duplicate key value violates unique constraint "enrollments_pkey"',
      status: 409,
    });

    expect(error.code).toBe('CONFLICT');
    expect(error.causeCode).toBe('23505');
  });

  it('maps HTTP 429 to RATE_LIMIT with retry allowed', () => {
    const error = mapSupabaseError({ status: 429, message: 'Too Many Requests' });

    expect(error.code).toBe('RATE_LIMIT');
    expect(error.retryable).toBe(true);
    expect(error.causeCode).toBe('429');
  });

  it('maps database RATE_LIMITED trigger errors to RATE_LIMIT', () => {
    const error = mapSupabaseError({ code: 'P0001', message: 'RATE_LIMITED', status: 400 });

    expect(error.code).toBe('RATE_LIMIT');
    expect(error.safeMessage).toContain('bekleyin');
  });

  it('maps transport failures to NETWORK', () => {
    const fromMessage = mapSupabaseError(new TypeError('Network request failed'));
    expect(fromMessage.code).toBe('NETWORK');
    expect(fromMessage.retryable).toBe(true);

    const fromNode = mapSupabaseError(new Error('fetch failed'));
    expect(fromNode.code).toBe('NETWORK');

    const fromTimeout = mapSupabaseError({ message: 'connect ETIMEDOUT 10.0.0.1:443' });
    expect(fromTimeout.code).toBe('NETWORK');
  });

  it('keeps 5xx gateway failures retryable-generic (timeout outcome unknown)', () => {
    expect(mapSupabaseError({ status: 504 }).code).toBe('UNKNOWN');
    expect(mapSupabaseError({ statusCode: 502 }).code).toBe('UNKNOWN');
  });

  it('falls back to a safe generic error for unknown codes', () => {
    const error = mapSupabaseError({ code: 'PGRST999', message: 'unexpected backend behaviour' });

    expect(error.code).toBe('UNKNOWN');
    expect(error.messageKey).toBe('error.unknown');
    expect(error.safeMessage).not.toContain('unexpected backend behaviour');
    expect(error.causeCode).toBe('PGRST999');
  });

  it('never leaks long raw values that arrive in the error code slot', () => {
    const leaked = `Bearer ${'eyJhbGciOiJIUzI1NiJ9'.repeat(6)}`;
    const error = mapSupabaseError({ code: leaked, message: 'boom' });

    expect(error.causeCode).toBeNull();
    expect(JSON.stringify(error.toJSON())).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });

  it('keeps the raw message out of the user-facing payload', () => {
    const error = mapSupabaseError({
      code: 'XX000',
      message: 'password=hunter2 token=eyJhbGciOi.payload.sig',
    });

    const serialized = JSON.stringify(error.toJSON());
    expect(serialized).not.toContain('hunter2');
    expect(serialized).not.toContain('eyJhbGciOi');
    expect(error.safeMessage).toBe('Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.');
  });

  it('maps aborts and 401/403/404/409/5xx statuses', () => {
    expect(mapSupabaseError({ name: 'AbortError' }).code).toBe('NETWORK');
    expect(mapSupabaseError({ name: 'AbortError' }).retryable).toBe(false);
    expect(mapSupabaseError('account_switched').code).toBe('NETWORK');
    expect(mapSupabaseError('account_switched').causeCode).toBe('ABORT_ERR');
    expect(mapSupabaseError('account_switched').retryable).toBe(false);
    expect(mapSupabaseError({ name: 'TimeoutError' }).code).toBe('NETWORK');
    expect(mapSupabaseError({ status: 401 }).code).toBe('AUTH_REQUIRED');
    expect(mapSupabaseError({ status: 403 }).code).toBe('FORBIDDEN');
    expect(mapSupabaseError({ status: 404 }).code).toBe('NOT_FOUND');
    expect(mapSupabaseError({ status: 409 }).code).toBe('CONFLICT');
    expect(mapSupabaseError({ status: 500 }).code).toBe('UNKNOWN');
  });

  it('passes AppError instances through unchanged', () => {
    const original = new AppError({
      code: 'VALIDATION',
      messageKey: 'error.validation',
      safeMessage: 'Girilen bilgiler geçersiz görünüyor.',
    });

    expect(mapSupabaseError(original)).toBe(original);
  });
});

describe('normalizeAuthError', () => {
  it('preserves rate limiting', () => {
    const error = normalizeAuthError({ status: 429, message: 'too many requests' }, 'signIn');

    expect(error.code).toBe('RATE_LIMIT');
    expect(error.messageKey).toBe('auth.rateLimited');
    expect(error.causeCode).toBe('429');
  });

  it('preserves network failures', () => {
    const error = normalizeAuthError(new TypeError('Network request failed'), 'signUp');

    expect(error.code).toBe('NETWORK');
  });

  it('does not disclose whether an account exists on sign-in', () => {
    const unknownUser = normalizeAuthError(
      { code: 'invalid_credentials', message: 'Invalid login credentials' },
      'signIn',
    );
    const wrongPassword = normalizeAuthError(
      { code: 'invalid_credentials', message: 'Invalid login credentials' },
      'signIn',
    );

    expect(unknownUser.code).toBe('AUTH_REQUIRED');
    expect(unknownUser.messageKey).toBe('auth.invalidCredentials');
    expect(wrongPassword.messageKey).toBe(unknownUser.messageKey);
    expect(wrongPassword.safeMessage).toBe(unknownUser.safeMessage);
  });

  it('normalizes password reset, exchange and update failures', () => {
    expect(normalizeAuthError({ message: 'User not found' }, 'resetPassword').code).toBe(
      'VALIDATION',
    );
    expect(normalizeAuthError({ message: 'invalid grant' }, 'exchange').messageKey).toBe(
      'auth.callbackInvalid',
    );
    expect(normalizeAuthError({ message: 'weak password' }, 'updatePassword').messageKey).toBe(
      'auth.updatePasswordFailed',
    );
    expect(normalizeAuthError({ message: 'email exists' }, 'signUp').messageKey).toBe(
      'auth.signUpFailed',
    );
  });

  it('sanitizes oversized raw codes in auth failures', () => {
    const error = normalizeAuthError(
      { code: 'x'.repeat(200), message: 'invalid grant' },
      'exchange',
    );

    expect(error.causeCode).toBe('PKCE_INVALID');
  });
});

describe('V24 CAPTCHA failure mapping', () => {
  const captchaError = {
    code: 'captcha_failed',
    status: 400,
    message: 'captcha protection: request disallowed (captcha_failed)',
  };

  it.each(['signIn', 'signUp', 'resetPassword', 'resendVerification', 'exchange'] as const)(
    'maps CAPTCHA failures in %s context to auth.captchaFailed',
    (context) => {
      const error = normalizeAuthError(captchaError, context);
      expect(error.code).toBe('VALIDATION');
      expect(error.messageKey).toBe('auth.captchaFailed');
      expect(error.causeCode).toBe('CAPTCHA_FAILED');
      expect(error.retryable).toBe(true);
      expect(error.safeMessage).toBe('Doğrulama başlatılamadı.');
      expect(error.safeMessage).not.toMatch(/captcha_failed|disallowed/i);
    },
  );

  it('maps HTTP 400 CAPTCHA protection messages in mapSupabaseError', () => {
    for (const message of [
      'captcha protection: request disallowed (timeout-or-duplicate)',
      'Captcha verification process failed',
      'turnstile verification failed',
    ]) {
      const error = mapSupabaseError({ status: 400, message });
      expect(error.code).toBe('VALIDATION');
      expect(error.messageKey).toBe('auth.captchaFailed');
      expect(error.causeCode).toBe('CAPTCHA_FAILED');
      expect(error.safeMessage).toBe('Doğrulama başlatılamadı.');
    }
  });

  it('maps an Edge Function CAPTCHA machine code without a message', () => {
    const error = mapSupabaseError({ code: 'CAPTCHA_REQUIRED', status: 422 });
    expect(error.messageKey).toBe('auth.captchaFailed');
    expect(error.retryable).toBe(true);
  });

  it('maps HTTP 422 to VALIDATION instead of UNKNOWN', () => {
    const error = mapSupabaseError({ status: 422 });
    expect(error.code).toBe('VALIDATION');
    expect(error.messageKey).toBe('error.validation');
    expect(error.retryable).toBe(false);
    expect(error.causeCode).toBe('422');
  });
});

describe('describeEdgeFunctionError', () => {
  it('reads the whitelisted machine code and status from the unread response body', async () => {
    const failure = await describeEdgeFunctionError({
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: {
        status: 422,
        json: async () => ({ error: { code: 'CAPTCHA_REQUIRED', message: 'Güvenlik doğrulaması gerekli.' } }),
      },
    });
    expect(failure).toEqual({ status: 422, code: 'CAPTCHA_REQUIRED' });
  });

  it('never returns server message text', async () => {
    const failure = await describeEdgeFunctionError({
      context: {
        status: 401,
        json: async () => ({ error: { code: 'INVALID_PASSWORD', message: 'user student@beun.edu.tr hunter2' } }),
      },
    });
    expect(failure).toEqual({ status: 401, code: 'INVALID_PASSWORD' });
    expect(JSON.stringify(failure)).not.toMatch(/hunter2|beun\.edu\.tr/);
  });

  it('rejects non-code shapes and unreadable or consumed bodies', async () => {
    expect(await describeEdgeFunctionError({
      context: { status: 401, json: async () => ({ error: { code: 'tok_secret_material_abcdef' } }) },
    })).toEqual({ status: 401 });
    expect(await describeEdgeFunctionError({
      context: { status: 500, json: async () => { throw new Error('consumed'); } },
    })).toEqual({ status: 500 });
    expect(await describeEdgeFunctionError({ context: { status: 403 } })).toEqual({ status: 403 });
    expect(await describeEdgeFunctionError(null)).toEqual({});
    expect(await describeEdgeFunctionError({ code: 'noSuchColumn', status: 400 })).toEqual({
      status: 400,
      code: 'noSuchColumn',
    });
  });
});

describe('logSafeError', () => {
  it('emits only correlation metadata, never raw messages or tokens', () => {
    const entries: SafeErrorLogEntry[] = [];
    const error = mapSupabaseError(
      { code: '42501', message: 'jwt=eyJhbGciOiJIUzI1NiJ9.secret.sig' },
      'cor_test_1',
    );

    logSafeError(error, (entry) => entries.push(entry));

    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual({
      correlationId: 'cor_test_1',
      code: 'FORBIDDEN',
      messageKey: 'error.forbidden',
      causeCode: '42501',
    });
    expect(JSON.stringify(entries)).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });

  it('generates unique, non-PII correlation ids', () => {
    const first = generateCorrelationId();
    const second = generateCorrelationId();

    expect(first).toMatch(/^cor_[a-z0-9]+_[a-z0-9]+$/);
    expect(first).not.toBe(second);
  });
});
