import { EDGE_ERROR_CODE_TO_ERROR_CODE } from '@/contracts/errors';
import { mapSupabaseError } from '@/services/supabase/errorMapper';

/**
 * V24 Wave 4 (A01) — the account-deletion Edge Function reports machine codes the
 * client did not know. Each one needs its own actionable message and its own
 * retry class, and the generic 500 path must stay generic.
 */
describe('Account deletion Edge error mapping', () => {
  it('maps REAUTH_CAPTCHA_REQUIRED to an app-update instruction and does not retry', () => {
    const mapped = mapSupabaseError({ status: 502, code: 'REAUTH_CAPTCHA_REQUIRED' });

    expect(mapped.code).toBe('VALIDATION');
    expect(mapped.messageKey).toBe('auth.reauthCaptchaRequired');
    expect(mapped.retryable).toBe(false);
    expect(mapped.safeMessage).toContain('Uygulamayı güncelleyip tekrar deneyin');
    expect(mapped.causeCode).toBe('REAUTH_CAPTCHA_REQUIRED');
  });

  it('does not let the generic CAPTCHA branch swallow REAUTH_CAPTCHA_REQUIRED', () => {
    const mapped = mapSupabaseError({ status: 503, code: 'REAUTH_CAPTCHA_REQUIRED' });

    expect(mapped.messageKey).not.toBe('auth.captchaFailed');
    expect(mapped.messageKey).toBe('auth.reauthCaptchaRequired');
  });

  it('maps REAUTH_UNAVAILABLE to a retryable service outage', () => {
    const mapped = mapSupabaseError({ status: 503, code: 'REAUTH_UNAVAILABLE' });

    expect(mapped.code).toBe('NETWORK');
    expect(mapped.messageKey).toBe('auth.reauthUnavailable');
    expect(mapped.retryable).toBe(true);
    expect(mapped.safeMessage).toContain('tekrar deneyin');
    expect(mapped.causeCode).toBe('REAUTH_UNAVAILABLE');
  });

  it('maps ACCOUNT_DELETE_FAILED to a retryable failure message', () => {
    const mapped = mapSupabaseError({ status: 500, code: 'ACCOUNT_DELETE_FAILED' });

    expect(mapped.messageKey).toBe('error.accountDeleteFailed');
    expect(mapped.retryable).toBe(true);
    expect(mapped.safeMessage).toContain('Hesap silme talebi oluşturulamadı');
    expect(mapped.causeCode).toBe('ACCOUNT_DELETE_FAILED');
  });

  it('maps CONFIGURATION_ERROR to a non-retryable misconfiguration message', () => {
    const mapped = mapSupabaseError({ status: 500, code: 'CONFIGURATION_ERROR' });

    expect(mapped.messageKey).toBe('error.deleteServiceMisconfigured');
    expect(mapped.retryable).toBe(false);
    expect(mapped.safeMessage).toContain('Hesap silme servisi');
    expect(mapped.causeCode).toBe('CONFIGURATION_ERROR');
  });

  it('keeps an unknown 500 on the generic UNKNOWN message', () => {
    const mapped = mapSupabaseError({ status: 500 });

    expect(mapped.code).toBe('UNKNOWN');
    expect(mapped.messageKey).toBe('error.unknown');
    expect(mapped.safeMessage).toBe('Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.');
  });

  it('keeps an unmapped server code on the generic UNKNOWN message', () => {
    const mapped = mapSupabaseError({ status: 503, code: 'SERVER_ERROR' });

    expect(mapped.code).toBe('UNKNOWN');
    expect(mapped.messageKey).toBe('error.unknown');
    expect(mapped.safeMessage).toBe('Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.');
  });

  it('publishes the Edge codes in the locked error contract', () => {
    expect(Object.keys(EDGE_ERROR_CODE_TO_ERROR_CODE).sort()).toEqual([
      'ACCOUNT_DELETE_FAILED',
      'CONFIGURATION_ERROR',
      'REAUTH_CAPTCHA_REQUIRED',
      'REAUTH_UNAVAILABLE',
    ]);
  });
});
