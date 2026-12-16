// Canonical Supabase Edge Function: account-delete
// Aligns mobile & web on the KVKK-compliant privacy_requests lifecycle:
//   - JWT verified at gateway (verify_jwt = true) and in code (own account only, zero IDOR)
//   - Normalized confirmation phrase ("HESABIMI SIL" / "HESABIMI SİL")
//   - Explicit Cloudflare Turnstile contract: server-side siteverify when
//     TURNSTILE_SECRET_KEY is deployed, fail closed, documented 'off' mode
//   - A03-W4: exactly ONE consumer of the single-use token (this siteverify gate).
//     If GoTrue's own hosted CAPTCHA is enabled and rejects the password re-auth,
//     the request is retried once with admin credentials (GoTrue exempts
//     requireAdminCredentials from verifyCaptcha) and ONLY because this request
//     already verified a Turnstile token; otherwise it fails closed with
//     REAUTH_CAPTCHA_REQUIRED instead of silently defeating the bot check.
//   - Password re-authentication for email identities + AAL2 MFA check when enrolled
//   - Idempotent duplicate protection (409 ACCOUNT_DELETE_PENDING on active pending/in_review)
//   - Creates the privacy_requests row only through the 0067 SECURITY DEFINER RPC
//     file_deletion_request (service_role) + writes audit_logs via service_role;
//     direct client inserts are closed by the 0067 guard trigger
// eslint-disable-next-line import/no-unresolved -- Deno resolves the pinned URL import.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import {
  buildAdminReauthRequest,
  buildCorsHeaders,
  classifyGoTrueReauthError,
  classifyRpcFailure,
  decideReauthFallback,
  decideTurnstileCaptcha,
  evaluateTurnstileSiteverify,
  formatAccountDeleteLog,
  type GoTrueReauthOutcome,
  hasEmailIdentity,
  MAX_ACCOUNT_DELETE_BODY_BYTES,
  parseAccountDeleteRequest,
  parseAllowedOrigins,
  parseTurnstileAllowedHostnames,
  requiresMfaStepUp,
  resolveTurnstileCaptchaMode,
  shouldRejectUnconfiguredOrigin,
  TURNSTILE_SITEVERIFY_URL,
  type TurnstileSiteverifyPayload,
} from './validation.ts';

function jsonResponse(status: number, body: unknown, corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

async function readBoundedBody(request: Request, maxBytes: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new Error('BODY_TOO_LARGE');
      }
      body += decoder.decode(value, { stream: true });
    }
    return body + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function firstForwardedIp(header: string | null): string | null {
  const first = header?.split(',')[0]?.trim();
  return first && first.length <= 45 ? first : null;
}

/**
 * Server-side Turnstile verification. The secret only ever travels to
 * Cloudflare's siteverify endpoint; neither the secret nor the raw token is
 * logged or echoed. A transport failure throws so the caller fails closed.
 */
async function verifyTurnstileToken(
  token: string,
  secret: string,
  remoteIp: string | null,
): Promise<TurnstileSiteverifyPayload> {
  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp) form.set('remoteip', remoteIp);
  const response = await fetch(TURNSTILE_SITEVERIFY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  if (!response.ok) throw new Error('SITEVERIFY_HTTP_ERROR');
  return (await response.json()) as TurnstileSiteverifyPayload;
}

/**
 * A03-W4: one password grant carrying admin credentials, which GoTrue's
 * `verifyCaptcha` middleware explicitly exempts. Never receives the Turnstile
 * token; the password is written only into the request body and never logged.
 * Returns the classified GoTrue outcome plus the authenticated user id, or
 * 'transport_error' for any unreadable/failed transport.
 */
async function postAdminReauth(
  supabaseUrl: string,
  serviceKey: string,
  email: string,
  password: string,
): Promise<{ outcome: GoTrueReauthOutcome; userId: string | null }> {
  let request: ReturnType<typeof buildAdminReauthRequest>;
  try {
    request = buildAdminReauthRequest({ supabaseUrl, serviceKey, email, password });
  } catch {
    return { outcome: 'transport_error', userId: null };
  }
  let response: Response;
  try {
    response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: request.body,
    });
  } catch {
    return { outcome: 'transport_error', userId: null };
  }
  let payload: Record<string, unknown>;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    return { outcome: 'transport_error', userId: null };
  }
  if (response.ok) {
    const user = (payload.user ?? payload) as Record<string, unknown> | undefined;
    const userId = typeof user?.id === 'string' ? user.id : null;
    return userId ? { outcome: 'ok', userId } : { outcome: 'transport_error', userId: null };
  }
  return {
    outcome: classifyGoTrueReauthError({
      status: response.status,
      code: typeof payload.error_code === 'string' ? payload.error_code : undefined,
      message: typeof payload.msg === 'string' ? payload.msg : undefined,
    }),
    userId: null,
  };
}

async function handleRequest(request: Request): Promise<Response> {
  const rawOrigins = Deno.env.get('APP_WEB_ORIGINS') ?? Deno.env.get('APP_ORIGIN') ?? '';
  const allowedOrigins = parseAllowedOrigins(rawOrigins);
  const requestOrigin = request.headers.get('Origin')?.trim().replace(/\/+$/, '') ?? '';
  const source: 'web' | 'mobile' = requestOrigin ? 'web' : 'mobile';

  // A02-D7 fix: an unset origin allowlist is only a misconfiguration for
  // browser (Origin-carrying) callers. Origin-less native calls proceed and are
  // gated by JWT + body validation + captcha contract below; a foreign Origin
  // is still rejected (403) once an allowlist exists.
  if (shouldRejectUnconfiguredOrigin(allowedOrigins, requestOrigin)) {
    return jsonResponse(
      503,
      { error: { code: 'CONFIGURATION_ERROR', message: 'Servis yapılandırması eksik.' } },
      buildCorsHeaders(null),
    );
  }

  const originAllowed = Boolean(requestOrigin) && allowedOrigins.includes(requestOrigin);
  const cors = buildCorsHeaders(originAllowed ? requestOrigin : null);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: originAllowed ? 204 : 403, headers: cors });
  }
  if (requestOrigin && !originAllowed) {
    return jsonResponse(
      403,
      { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Bu kaynaktan istek kabul edilmiyor.' } },
      cors,
    );
  }
  if (request.method !== 'POST') {
    return jsonResponse(
      405,
      { error: { code: 'METHOD_NOT_ALLOWED', message: 'Yalnız POST desteklenir.' } },
      cors,
    );
  }

  const authorization = request.headers.get('Authorization') ?? '';
  const token = /^Bearer\s+([^\s]+)$/i.exec(authorization)?.[1] ?? '';
  if (!token) {
    return jsonResponse(401, { error: { code: 'AUTH_REQUIRED', message: 'Oturum gerekli.' } }, cors);
  }

  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !anonKey || !serviceKey) {
    return jsonResponse(
      503,
      { error: { code: 'CONFIGURATION_ERROR', message: 'Servis yapılandırması eksik.' } },
      cors,
    );
  }

  let rawBody: string | null;
  try {
    rawBody = await readBoundedBody(request, MAX_ACCOUNT_DELETE_BODY_BYTES);
  } catch (err) {
    if (err instanceof Error && err.message === 'BODY_TOO_LARGE') {
      return jsonResponse(413, { error: { code: 'INVALID_BODY', message: 'İstek gövdesi çok büyük.' } }, cors);
    }
    return jsonResponse(400, { error: { code: 'INVALID_BODY', message: 'Geçersiz istek gövdesi.' } }, cors);
  }
  if (!rawBody) {
    return jsonResponse(400, { error: { code: 'INVALID_BODY', message: 'Geçersiz istek gövdesi.' } }, cors);
  }

  const parsed = parseAccountDeleteRequest(rawBody);
  if (!parsed.ok) {
    if (parsed.reason === 'confirmation_mismatch') {
      return jsonResponse(
        422,
        { error: { code: 'CONFIRMATION_MISMATCH', message: 'Onay ifadesi "HESABIMI SIL" olmalıdır.' } },
        cors,
      );
    }
    return jsonResponse(400, { error: { code: 'INVALID_BODY', message: 'Geçersiz istek gövdesi.' } }, cors);
  }

  // Explicit CAPTCHA contract (server-controlled config only). Runs before the
  // password re-auth so the GoTrue password endpoint cannot be hammered
  // without a human challenge once the owner deploys the secret.
  const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY')?.trim() ?? '';
  const turnstileAllowedHosts = parseTurnstileAllowedHostnames(
    Deno.env.get('TURNSTILE_ALLOWED_HOSTNAMES') ?? '',
  );
  const captchaMode = resolveTurnstileCaptchaMode(
    turnstileSecret.length > 0,
    turnstileAllowedHosts.length > 0,
  );
  const captchaDecision = decideTurnstileCaptcha(captchaMode, parsed.captchaToken);
  if (captchaDecision.kind === 'reject') {
    console.warn(formatAccountDeleteLog({ outcome: 'captcha_rejected', source }));
    return jsonResponse(
      422,
      { error: { code: 'CAPTCHA_REQUIRED', message: 'Güvenlik doğrulaması gerekli. Lütfen tekrar deneyin.' } },
      cors,
    );
  }
  let captchaTokenVerified = false;
  if (captchaMode !== 'off' && parsed.captchaToken) {
    let siteverifyPayload: TurnstileSiteverifyPayload;
    try {
      siteverifyPayload = await verifyTurnstileToken(
        parsed.captchaToken,
        turnstileSecret,
        firstForwardedIp(request.headers.get('x-forwarded-for')),
      );
    } catch {
      // Fail closed without leaking why: no secret/token material in logs.
      console.error(formatAccountDeleteLog({ outcome: 'captcha_verify_unavailable', source }));
      return jsonResponse(
        503,
        { error: { code: 'CAPTCHA_UNAVAILABLE', message: 'Güvenlik doğrulaması şu anda yapılamıyor. Lütfen daha sonra tekrar deneyin.' } },
        cors,
      );
    }
    const captchaVerdict = evaluateTurnstileSiteverify(siteverifyPayload, turnstileAllowedHosts);
    if (captchaVerdict.kind === 'reject') {
      console.warn(formatAccountDeleteLog({
        outcome: 'captcha_rejected',
        source,
        errorCodes: captchaVerdict.errorCodes,
      }));
      return jsonResponse(
        401,
        { error: { code: 'CAPTCHA_FAILED', message: 'Güvenlik doğrulaması başarısız. Lütfen tekrar deneyin.' } },
        cors,
      );
    }
    // The token has now been spent at Cloudflare. Remember only the boolean: it
    // authorises the admin-credential re-auth fallback below and nothing else.
    captchaTokenVerified = captchaVerdict.reason === 'verified';
  }

  const authOptions = { persistSession: false, autoRefreshToken: false };
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: authOptions,
  });

  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  const user = userData.user;
  if (userError || !user) {
    return jsonResponse(401, { error: { code: 'AUTH_REQUIRED', message: 'Oturum doğrulanamadı.' } }, cors);
  }

  const emailIdentity = hasEmailIdentity(user.identities);
  if (emailIdentity) {
    if (!parsed.password || !user.email) {
      return jsonResponse(422, { error: { code: 'PASSWORD_REQUIRED', message: 'Parola gerekli.' } }, cors);
    }
    const verifier = createClient(url, anonKey, { auth: authOptions });
    // A02-D5 + A03-W4: the Turnstile token is redeemed exactly ONCE, by siteverify
    // above. Nothing captcha-related is ever attached to the GoTrue grant; if the
    // owner enables GoTrue's own hosted CAPTCHA, the anon-key grant below is
    // refused with error_code "captcha_failed" and this request falls back to a
    // single admin-credential grant (documented exemption) only when a token was
    // verified here. Without a verified token it fails closed and visibly.
    const { error: passwordError } = await verifier.auth.signInWithPassword({
      email: user.email,
      password: parsed.password,
    });
    const reauthOutcome = classifyGoTrueReauthError(passwordError);
    if (reauthOutcome !== 'ok') {
      const fallback = decideReauthFallback({ outcome: reauthOutcome, captchaTokenVerified });
      if (fallback === 'admin_exempt') {
        const adminReauth = await postAdminReauth(url, serviceKey, user.email, parsed.password);
        if (adminReauth.outcome === 'ok' && adminReauth.userId === user.id) {
          console.warn(formatAccountDeleteLog({
            outcome: 'reauth_admin_exempt',
            userId: user.id,
            source,
          }));
        } else if (adminReauth.outcome === 'invalid_credentials') {
          console.warn(formatAccountDeleteLog({
            outcome: 'reauth_failed',
            userId: user.id,
            source,
          }));
          return jsonResponse(
            401,
            { error: { code: 'INVALID_PASSWORD', message: 'Parola doğrulanamadı.' } },
            cors,
          );
        } else {
          console.error(formatAccountDeleteLog({
            outcome: 'reauth_unavailable',
            userId: user.id,
            source,
            errorCode: adminReauth.outcome,
          }));
          return jsonResponse(
            503,
            {
              error: {
                code: 'REAUTH_UNAVAILABLE',
                message: 'Kimlik doğrulama servisi şu anda yanıt vermiyor. Lütfen daha sonra tekrar deneyin.',
              },
            },
            cors,
          );
        }
      } else if (fallback === 'blocked_missing_captcha') {
        // Hosted CAPTCHA is on but this request brought no verified token: refuse
        // instead of using the service-role exemption as a silent bypass.
        console.error(formatAccountDeleteLog({
          outcome: 'reauth_captcha_blocked',
          userId: user.id,
          source,
        }));
        return jsonResponse(
          503,
          {
            error: {
              code: 'REAUTH_CAPTCHA_REQUIRED',
              message: 'Kimlik doğrulama için güvenlik doğrulaması gerekli. Uygulamayı güncelleyip tekrar deneyin.',
            },
          },
          cors,
        );
      } else if (fallback === 'transport_unavailable') {
        console.error(formatAccountDeleteLog({
          outcome: 'reauth_unavailable',
          userId: user.id,
          source,
          errorCode: reauthOutcome,
        }));
        return jsonResponse(
          503,
          {
            error: {
              code: 'REAUTH_UNAVAILABLE',
              message: 'Kimlik doğrulama servisi şu anda yanıt vermiyor. Lütfen daha sonra tekrar deneyin.',
            },
          },
          cors,
        );
      } else {
        console.warn(formatAccountDeleteLog({ outcome: 'reauth_failed', userId: user.id, source }));
        return jsonResponse(
          401,
          { error: { code: 'INVALID_PASSWORD', message: 'Parola doğrulanamadı.' } },
          cors,
        );
      }
    }
  }

  const { data: aalData } = await userClient.auth.mfa.getAuthenticatorAssuranceLevel();
  if (requiresMfaStepUp(user.factors, aalData)) {
    console.warn(formatAccountDeleteLog({ outcome: 'mfa_required', userId: user.id, source }));
    return jsonResponse(
      403,
      {
        error: {
          code: 'MFA_REQUIRED',
          message: 'Hesap silme talebi için iki adımlı doğrulama (MFA) gerekli.',
        },
      },
      cors,
    );
  }

  // Idempotency / duplicate protection: only one active deletion request per user.
  const { data: existingPending, error: pendingError } = await userClient
    .from('privacy_requests')
    .select('id, status')
    .eq('user_id', user.id)
    .eq('request_type', 'deletion')
    .in('status', ['pending', 'in_review'])
    .limit(1);

  if (pendingError) {
    console.error(formatAccountDeleteLog({
      outcome: 'request_insert_failed',
      userId: user.id,
      source,
      errorCode: pendingError.code,
    }));
    return jsonResponse(
      500,
      { error: { code: 'ACCOUNT_DELETE_FAILED', message: 'Hesap silme talebi oluşturulamadı.' } },
      cors,
    );
  }

  if (Array.isArray(existingPending) && existingPending.length > 0) {
    const existingId = existingPending[0]?.id;
    console.info(formatAccountDeleteLog({
      outcome: 'duplicate_pending',
      userId: user.id,
      requestId: typeof existingId === 'string' ? existingId : undefined,
      source,
    }));
    return jsonResponse(
      409,
      {
        error: {
          code: 'ACCOUNT_DELETE_PENDING',
          message: 'Zaten bekleyen bir hesap silme talebiniz bulunuyor.',
        },
        ...(typeof existingId === 'string' ? { requestId: existingId } : {}),
      },
      cors,
    );
  }

  // A02-D1 fix: direct client INSERT of deletion rows is closed by migration
  // 0067 (guard trigger + tightened policy). The canonical write goes through
  // the service_role-only SECURITY DEFINER RPC, which dedupes atomically; the
  // user_id passed is the Edge-verified JWT subject, never client input.
  const admin = createClient(url, serviceKey, { auth: authOptions });
  const details = emailIdentity
    ? 'Reauthenticated account deletion request.'
    : 'OAuth account deletion request pending authorized-team identity verification.';
  const { data: requestId, error: rpcError } = await admin.rpc('file_deletion_request', {
    p_user_id: user.id,
    p_details: details,
  });

  if (rpcError || typeof requestId !== 'string' || !requestId) {
    const rpcFailure = classifyRpcFailure(rpcError);
    if (rpcFailure === 'pending') {
      console.info(formatAccountDeleteLog({ outcome: 'duplicate_pending', userId: user.id, source }));
      return jsonResponse(
        409,
        {
          error: {
            code: 'ACCOUNT_DELETE_PENDING',
            message: 'Zaten bekleyen bir hesap silme talebiniz bulunuyor.',
          },
        },
        cors,
      );
    }
    if (rpcFailure === 'function_missing' || rpcFailure === 'guard_blocked') {
      // 0067 not applied yet while the function already uses the RPC route (the
      // corrected deploy order leaves this window open by design), or an
      // invoker-rights variant tripped the direct-insert guard. Retryable
      // configuration state, never a user-facing "silent failure".
      console.error(formatAccountDeleteLog({
        outcome: 'rpc_unavailable',
        userId: user.id,
        source,
        errorCode: rpcFailure,
      }));
      return jsonResponse(
        503,
        { error: { code: 'CONFIGURATION_ERROR', message: 'Servis yapılandırması eksik.' } },
        cors,
      );
    }
    console.error(formatAccountDeleteLog({
      outcome: 'request_insert_failed',
      userId: user.id,
      source,
      errorCode: rpcFailure,
    }));
    return jsonResponse(
      500,
      { error: { code: 'ACCOUNT_DELETE_FAILED', message: 'Hesap silme talebi oluşturulamadı.' } },
      cors,
    );
  }

  // Audit log via service_role (requires additive GRANT INSERT ON public.audit_logs TO service_role).
  // Never swallow errors silently: log failure class without PII.
  const { error: auditError } = await admin.from('audit_logs').insert({
    actor_id: user.id,
    action: 'auth.delete_account_requested',
    target_type: 'user',
    target_id: user.id,
    result: 'success',
    meta_json: {
      requestId,
      source,
      hasEmailIdentity: emailIdentity,
    },
  });

  if (auditError) {
    console.error(formatAccountDeleteLog({
      outcome: 'audit_insert_failed',
      userId: user.id,
      requestId,
      source,
      errorCode: auditError.code,
    }));
  } else {
    console.info(formatAccountDeleteLog({
      outcome: 'requested',
      userId: user.id,
      requestId,
      source,
    }));
  }

  return jsonResponse(
    200,
    {
      ok: true,
      mode: 'privacy_request',
      status: 'pending',
      requestId,
    },
    cors,
  );
}

Deno.serve(async (request) => {
  try {
    return await handleRequest(request);
  } catch {
    console.error(formatAccountDeleteLog({ outcome: 'server_error' }));
    return new Response(
      JSON.stringify({ error: { code: 'SERVER_ERROR', message: 'Beklenmeyen bir sunucu hatası oluştu.' } }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin' },
      },
    );
  }
});
