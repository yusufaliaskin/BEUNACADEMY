import {
  DELETE_CONFIRMATION_PHRASE,
  formatAccountDeleteLog,
  hasEmailIdentity,
  isDeletionConfirmationValid,
  normalizeDeletionConfirmation,
  parseAccountDeleteRequest,
  parseAllowedOrigins,
  requiresMfaStepUp,
} from '../../supabase/functions/account-delete/validation';

describe('account-delete edge function validation', () => {
  it('normalizes Turkish dotted and dotless I to the canonical phrase', () => {
    expect(DELETE_CONFIRMATION_PHRASE).toBe('HESABIMI SIL');
    expect(normalizeDeletionConfirmation('  hesabımı sil  ')).toBe('HESABIMI SIL');
    expect(normalizeDeletionConfirmation('HESABIMI SİL')).toBe('HESABIMI SIL');
    expect(isDeletionConfirmationValid('HESABIMI SİL')).toBe(true);
    expect(isDeletionConfirmationValid('HESABIMI SIL')).toBe(true);
    expect(isDeletionConfirmationValid('DELETE')).toBe(false);
    expect(isDeletionConfirmationValid(123)).toBe(false);
  });

  it('parses valid payloads and rejects malformed bodies or mismatched phrases', () => {
    expect(parseAccountDeleteRequest('{bad')).toEqual({ ok: false, reason: 'invalid_body' });
    expect(parseAccountDeleteRequest('[]')).toEqual({ ok: false, reason: 'invalid_body' });
    expect(parseAccountDeleteRequest(JSON.stringify({ confirmation: 'NOPE' }))).toEqual({
      ok: false,
      reason: 'confirmation_mismatch',
    });
    expect(parseAccountDeleteRequest(JSON.stringify({ confirmation: 'HESABIMI SİL', password: 42 }))).toEqual({
      ok: false,
      reason: 'invalid_password_type',
    });
    expect(
      parseAccountDeleteRequest(
        JSON.stringify({ confirmation: '  hesabımı sil ', password: 'secret', captchaToken: ' tok ' }),
      ),
    ).toEqual({
      ok: true,
      confirmation: 'HESABIMI SIL',
      password: 'secret',
      captchaToken: 'tok',
    });
    expect(parseAccountDeleteRequest(JSON.stringify({ confirmation: 'HESABIMI SIL' }))).toEqual({
      ok: true,
      confirmation: 'HESABIMI SIL',
      password: null,
      captchaToken: null,
    });
  });

  it('parses allowed origins fail-closed and rejects wildcards', () => {
    expect(parseAllowedOrigins('')).toEqual([]);
    expect(parseAllowedOrigins('*, javascript:alert(1), https://beun.academy/')).toEqual([
      'https://beun.academy',
    ]);
    expect(parseAllowedOrigins('http://localhost:18082, https://app.beun.edu.tr')).toEqual([
      'http://localhost:18082',
      'https://app.beun.edu.tr',
    ]);
  });

  it('detects email identity vs OAuth-only accounts', () => {
    expect(hasEmailIdentity([{ provider: 'email' }])).toBe(true);
    expect(hasEmailIdentity([{ provider: 'google' }])).toBe(false);
    expect(hasEmailIdentity(undefined)).toBe(false);
  });

  it('enforces MFA AAL2 step-up when a verified factor is enrolled', () => {
    expect(requiresMfaStepUp([], { currentLevel: 'aal1', nextLevel: 'aal1' })).toBe(false);
    expect(requiresMfaStepUp([{ status: 'unverified' }], { currentLevel: 'aal1', nextLevel: 'aal1' })).toBe(false);
    expect(requiresMfaStepUp([{ status: 'verified' }], { currentLevel: 'aal1', nextLevel: 'aal2' })).toBe(true);
    expect(requiresMfaStepUp([{ status: 'verified' }], { currentLevel: 'aal2', nextLevel: 'aal2' })).toBe(false);
    expect(requiresMfaStepUp(undefined, { currentLevel: 'aal1', nextLevel: 'aal2' })).toBe(true);
  });

  it('formats PII-free structured audit logs', () => {
    const parsed = JSON.parse(
      formatAccountDeleteLog({
        outcome: 'requested',
        userId: 'u-1',
        requestId: 'req-1',
        source: 'web',
      }),
    ) as Record<string, unknown>;
    expect(parsed).toEqual({
      fn: 'account-delete',
      outcome: 'requested',
      userId: 'u-1',
      requestId: 'req-1',
      source: 'web',
    });
  });
});
