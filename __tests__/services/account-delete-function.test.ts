import {
  buildCorsHeaders,
  DELETE_CONFIRMATION_PHRASE,
  decideTurnstileCaptcha,
  evaluateTurnstileSiteverify,
  formatAccountDeleteLog,
  hasEmailIdentity,
  isDeletionConfirmationValid,
  normalizeDeletionConfirmation,
  parseAccountDeleteRequest,
  parseAllowedOrigins,
  parseTurnstileAllowedHostnames,
  requiresMfaStepUp,
  resolveTurnstileCaptchaMode,
  sanitizeTurnstileErrorCodes,
  shouldRejectUnconfiguredOrigin,
  TURNSTILE_SITEVERIFY_URL,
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

  it('never emits token or secret material in captcha rejection logs', () => {
    const line = formatAccountDeleteLog({
      outcome: 'captcha_rejected',
      source: 'mobile',
      errorCodes: ['timeout-or-duplicate'],
    });
    expect(line).not.toMatch(/secret/i);
    expect(line).toContain('timeout-or-duplicate');
    expect(JSON.parse(line).fn).toBe('account-delete');
  });

  it('resolves the captcha mode explicitly from server config', () => {
    expect(resolveTurnstileCaptchaMode(false, false)).toBe('off');
    expect(resolveTurnstileCaptchaMode(false, true)).toBe('off');
    expect(resolveTurnstileCaptchaMode(true, false)).toBe('enforce-if-token');
    expect(resolveTurnstileCaptchaMode(true, true)).toBe('required');
  });

  it('decides pre-network: off keeps legacy flows, required fails closed without a token', () => {
    expect(decideTurnstileCaptcha('off', null)).toEqual({ kind: 'pass', reason: 'disabled' });
    expect(decideTurnstileCaptcha('required', null)).toEqual({
      kind: 'reject',
      reason: 'required_token_missing',
    });
    expect(decideTurnstileCaptcha('enforce-if-token', null)).toEqual({
      kind: 'pass',
      reason: 'optional_absent',
    });
    expect(decideTurnstileCaptcha('required', 'tok')).toEqual({ kind: 'pass', reason: 'verified' });
  });

  it('parses and sanitizes allowlist hostnames and siteverify error codes', () => {
    expect(parseTurnstileAllowedHostnames(' BEUN.ACADEMY ,localhost,javascript:alert(1),')).toEqual([
      'beun.academy',
      'localhost',
    ]);
    expect(parseTurnstileAllowedHostnames('')).toEqual([]);
    expect(sanitizeTurnstileErrorCodes('nope')).toEqual([]);
    expect(sanitizeTurnstileErrorCodes([1, 'invalid-input-response'])).toEqual(['invalid-input-response']);
    expect(sanitizeTurnstileErrorCodes(Array.from({ length: 20 }, (_, i) => `code-${i}`))).toHaveLength(8);
    expect(TURNSTILE_SITEVERIFY_URL).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
  });

  it('gates the CONFIGURATION_ERROR on a present Origin (A02-D7)', () => {
    // Origin-carrying caller with no allowlist -> 503 path stays.
    expect(shouldRejectUnconfiguredOrigin([], 'https://evil.example')).toBe(true);
    expect(shouldRejectUnconfiguredOrigin([], '  ')).toBe(false);
    expect(shouldRejectUnconfiguredOrigin([], '')).toBe(false);
    // Once an allowlist exists the unconfigured branch never fires; the
    // allowlist comparison handles foreign Origins (403) instead.
    expect(shouldRejectUnconfiguredOrigin(['https://beun.academy'], 'https://evil.example')).toBe(false);
    const allowed = parseAllowedOrigins('https://beun.academy');
    expect(allowed.includes('https://evil.example')).toBe(false);
    expect(allowed.includes('https://beun.academy')).toBe(true);
  });

  it('builds CORS headers that never echo a disallowed origin and never use wildcard', () => {
    const anon = buildCorsHeaders(null);
    expect(anon['Access-Control-Allow-Origin']).toBeUndefined();
    expect(anon['Vary']).toBe('Origin');
    const echoed = buildCorsHeaders('https://beun.academy');
    expect(echoed['Access-Control-Allow-Origin']).toBe('https://beun.academy');
    expect(JSON.stringify(echoed)).not.toContain('*');
  });

  it('evaluates siteverify payloads fail-closed', () => {
    expect(evaluateTurnstileSiteverify({ success: false, 'error-codes': ['timeout-or-duplicate'] }, []))
      .toEqual({ kind: 'reject', reason: 'token_invalid', errorCodes: ['timeout-or-duplicate'] });
    expect(evaluateTurnstileSiteverify({ success: true }, [])).toEqual({ kind: 'pass', reason: 'verified' });
    expect(evaluateTurnstileSiteverify({ success: true, hostname: 'evil.example' }, ['beun.academy'])).toEqual({
      kind: 'reject',
      reason: 'hostname_not_allowed',
    });
    expect(
      evaluateTurnstileSiteverify({ success: true, hostname: 'BEUN.ACADEMY' }, ['beun.academy']),
    ).toEqual({ kind: 'pass', reason: 'verified' });
    expect(evaluateTurnstileSiteverify({}, ['beun.academy'])).toEqual({
      kind: 'reject',
      reason: 'token_invalid',
    });
  });
});
