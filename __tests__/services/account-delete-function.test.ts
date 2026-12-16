import fs from 'node:fs';
import path from 'node:path';

import {
  buildAdminReauthRequest,
  buildCorsHeaders,
  classifyGoTrueReauthError,
  classifyRpcFailure,
  decideReauthFallback,
  DELETE_CONFIRMATION_PHRASE,
  decideTurnstileCaptcha,
  evaluateTurnstileSiteverify,
  formatAccountDeleteLog,
  GOTRUE_CAPTCHA_ERROR_CODE,
  GOTRUE_REAUTH_BODY_KEYS,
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

/**
 * A03-W4: the Edge's own siteverify gate and GoTrue's hosted CAPTCHA protection
 * are two consumers of one single-use Turnstile token. GoTrue v2.199.0 wraps
 * POST /token and does NOT exempt grant_type=password
 * (internal/api/middleware.go:288-308), it skips enforcement only for admin
 * credentials (middleware.go:254-257 -> auth.go:187-232 + requireAdmin
 * auth.go:79-93 with default JWT.AdminRoles ["service_role","supabase_admin"],
 * internal/conf/configuration.go:1168-1170), and it answers a missing token with
 * HTTP 400 / error_code "captcha_failed" / msg "captcha protection: request
 * disallowed (...)" (internal/api/apierrors/apierrors.go:48-66,
 * apierrors/errorcode.go:51). These cases pin the fail-closed reconciliation.
 */
describe('account-delete GoTrue captcha reconciliation (A03-W4)', () => {
  const captchaError = {
    name: 'AuthApiError',
    status: 400,
    code: GOTRUE_CAPTCHA_ERROR_CODE,
    message: 'captcha protection: request disallowed (no captcha_token found)',
  };
  const wrongPasswordError = {
    name: 'AuthApiError',
    status: 400,
    code: 'invalid_credentials',
    message: 'Invalid login credentials',
  };

  it('classifies a GoTrue captcha rejection apart from a credential failure', () => {
    expect(classifyGoTrueReauthError(captchaError)).toBe('captcha_blocked');
    // Message-only transport of the same signal must not depend on `code`.
    expect(classifyGoTrueReauthError({ message: 'captcha protection: request disallowed (bad-request)' }))
      .toBe('captcha_blocked');
    expect(classifyGoTrueReauthError(wrongPasswordError)).toBe('invalid_credentials');
    expect(classifyGoTrueReauthError('Invalid login credentials')).toBe('invalid_credentials');
    expect(classifyGoTrueReauthError(null)).toBe('ok');
    expect(classifyGoTrueReauthError(undefined)).toBe('ok');
  });

  it('treats an unreachable GoTrue as a transport failure, never as a wrong password', () => {
    expect(classifyGoTrueReauthError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }))
      .toBe('transport_error');
    expect(classifyGoTrueReauthError(new TypeError('fetch failed'))).toBe('transport_error');
    expect(classifyGoTrueReauthError({ message: 'request to auth/token timed out' })).toBe('transport_error');
    // Unrecognised shapes must not be reported to the user as "wrong password".
    expect(classifyGoTrueReauthError({ message: 'something unexpected' })).toBe('transport_error');
    expect(classifyGoTrueReauthError({ status: 502 })).toBe('transport_error');
  });

  it('grants the admin re-auth exemption only to a token this request verified', () => {
    expect(decideReauthFallback({ outcome: 'ok', captchaTokenVerified: false })).toBe('proceed');
    expect(decideReauthFallback({ outcome: 'invalid_credentials', captchaTokenVerified: true }))
      .toBe('invalid_credentials');
    expect(decideReauthFallback({ outcome: 'transport_error', captchaTokenVerified: true }))
      .toBe('transport_unavailable');
    expect(decideReauthFallback({ outcome: 'captcha_blocked', captchaTokenVerified: true }))
      .toBe('admin_exempt');
    expect(decideReauthFallback({ outcome: 'captcha_blocked', captchaTokenVerified: false }))
      .toBe('blocked_missing_captcha');
  });

  it('fails closed for token-less legacy clients when hosted captcha is enforced', () => {
    // vc9-shaped / captcha-less callers: the pre-network 'pass' means only that a
    // missing token is tolerated in 'enforce-if-token' mode. No token reaches
    // siteverify, so the Edge's verified-flag formula stays false and the
    // service-role exemption must NOT silently defeat GoTrue's bot protection.
    const legacy = decideTurnstileCaptcha('enforce-if-token', null);
    expect(legacy).toEqual({ kind: 'pass', reason: 'optional_absent' });
    const captchaTokenVerified = legacy.kind === 'pass' && legacy.reason === 'verified';
    expect(captchaTokenVerified).toBe(false);
    expect(decideReauthFallback({ outcome: 'captcha_blocked', captchaTokenVerified }))
      .toBe('blocked_missing_captcha');
    // Contrast: a token that actually cleared siteverify does authorise the exemption.
    const solved = evaluateTurnstileSiteverify({ success: true, hostname: 'beun.academy' }, ['beun.academy']);
    expect(decideReauthFallback({
      outcome: 'captcha_blocked',
      captchaTokenVerified: solved.kind === 'pass' && solved.reason === 'verified',
    })).toBe('admin_exempt');
  });

  it('builds a service-role re-auth request that carries no captcha token', () => {
    const request = buildAdminReauthRequest({
      supabaseUrl: 'https://uyallpcykygkdcezpgym.supabase.co/',
      serviceKey: 'service-role-jwt-placeholder',
      email: 'user@example.test',
      password: 'hunter2-not-logged',
    });
    expect(request.url).toBe('https://uyallpcykygkdcezpgym.supabase.co/auth/v1/token?grant_type=password');
    expect(request.headers.authorization).toBe('Bearer service-role-jwt-placeholder');
    expect(request.headers.apikey).toBe('service-role-jwt-placeholder');
    expect(request.headers['content-type']).toBe('application/json');
    expect(Object.keys(JSON.parse(request.body)).sort()).toEqual([...GOTRUE_REAUTH_BODY_KEYS].sort());
    expect(request.body).not.toMatch(/captcha/i);
    // The exemption is the credential header, never a re-spent token.
    expect(JSON.stringify(request)).not.toContain('gotrue_meta_security');
  });

  it('never forwards a spent Turnstile token to GoTrue on any re-auth path', () => {
    const spentToken = 'XXXX.DUMMY.TOKEN.XXXX';
    const request = buildAdminReauthRequest({
      supabaseUrl: 'https://uyallpcykygkdcezpgym.supabase.co',
      serviceKey: 'k',
      email: 'a@b.test',
      password: spentToken,
    });
    expect(request.headers.authorization).not.toContain(spentToken);
    expect(request.headers.apikey).not.toContain(spentToken);
    expect(request.url).not.toContain(spentToken);
    expect(GOTRUE_REAUTH_BODY_KEYS).not.toContain('gotrue_meta_security');
  });

  it('rejects the Cloudflare test-secret hostname so a staging key cannot clear a production allowlist', () => {
    // Documented behaviour: a test secret key always validates and always reports
    // hostname "example.com". With TURNSTILE_ALLOWED_HOSTNAMES set, that payload
    // must be rejected instead of silently passing.
    expect(evaluateTurnstileSiteverify({ success: true, hostname: 'example.com' }, ['beun.academy'])).toEqual({
      kind: 'reject',
      reason: 'hostname_not_allowed',
    });
    expect(evaluateTurnstileSiteverify({ success: true, hostname: 'example.com' }, ['beun.academy', 'example.com']))
      .toEqual({ kind: 'pass', reason: 'verified' });
  });

  it('keeps the new re-auth outcome labels PII-free', () => {
    for (const outcome of ['reauth_captcha_blocked', 'reauth_admin_exempt', 'reauth_unavailable'] as const) {
      const line = formatAccountDeleteLog({ outcome, userId: 'u-9', source: 'mobile' });
      const parsed = JSON.parse(line);
      expect(parsed.fn).toBe('account-delete');
      expect(parsed.outcome).toBe(outcome);
      expect(line).not.toMatch(/hunter2|password|token|secret/i);
    }
  });

  it('wires the exemption in the handler from the siteverify verdict only', () => {
    // index.ts is Deno-only (Deno.env / https: imports) so it cannot be imported
    // here. This pins the two wiring invariants the decision functions cannot
    // express on their own: the exemption flag comes from the POST-network
    // verdict, and no captcha material ever reaches the auth endpoint.
    const src = fs.readFileSync(
      path.join(process.cwd(), 'supabase/functions/account-delete/index.ts'),
      'utf8',
    );
    const assigns = [...src.matchAll(/\bcaptchaTokenVerified\s*=\s*([^;]+);/g)]
      .map((match) => match[1]?.trim() ?? '');
    expect(assigns).toEqual(['false', "captchaVerdict.reason === 'verified'"]);
    expect(assigns.filter((value) => value.includes('captchaDecision'))).toEqual([]);
    expect(src).toMatch(/decideReauthFallback\([\s\S]{0,160}captchaTokenVerified/);
    // One redemption site for the token: the siteverify helper (declaration + call).
    expect(src.match(/verifyTurnstileToken\(/g)).toHaveLength(2);
    expect(src.match(/signInWithPassword\(/g)).toHaveLength(1);
    expect(src).toContain('buildAdminReauthRequest');
    // The RPC failure taxonomy is wired, and no raw Postgres message is echoed.
    expect(src).toMatch(/const rpcFailure = classifyRpcFailure\(rpcError\)/);
    // No response body may carry a raw backend error object/string.
    expect(src).not.toMatch(/message:\s*\w*Error/);
    expect(src).not.toMatch(/gotrue_meta_security/);
    expect(src).toMatch(/REAUTH_CAPTCHA_REQUIRED/);
    expect(src).toMatch(/REAUTH_UNAVAILABLE/);
  });
});

/**
 * A03-W4: the RPC write path has three distinct operator-visible failures, and the
 * interim window created by the corrected deploy order (Edge first, 0067 second)
 * produces the "function does not exist" shape (PostgREST PGRST202), which must not
 * be reported as an opaque 500.
 */
describe('account-delete RPC failure classification (A03-W4)', () => {
  it('separates the pending duplicate from an un-deployed RPC', () => {
    expect(classifyRpcFailure({ message: 'error raising: deletion_request_pending', code: 'P0001' }))
      .toBe('pending');
    expect(classifyRpcFailure({
      message: 'Could not find the function public.file_deletion_request(p_details, p_user_id) in the schema cache',
      code: 'PGRST202',
    })).toBe('function_missing');
    expect(classifyRpcFailure({ message: 'deletion_requests_require_edge_function', code: '42501' }))
      .toBe('guard_blocked');
    expect(classifyRpcFailure({ message: 'permission denied for table privacy_requests' })).toBe('unknown');
    expect(classifyRpcFailure(null)).toBe('unknown');
    expect(classifyRpcFailure(undefined)).toBe('unknown');
    expect(classifyRpcFailure({})).toBe('unknown');
  });

  it('never leaks the message body into the classification result', () => {
    const secretish = { message: 'connect to hunter2@secret.internal failed', code: '08001' };
    expect(classifyRpcFailure(secretish)).toBe('unknown');
    const line = formatAccountDeleteLog({
      outcome: 'rpc_unavailable',
      userId: 'u-1',
      errorCode: classifyRpcFailure(secretish),
    });
    expect(line).not.toMatch(/hunter2|secret\.internal|08001/);
    expect(JSON.parse(line).errorCode).toBe('unknown');
  });
});
