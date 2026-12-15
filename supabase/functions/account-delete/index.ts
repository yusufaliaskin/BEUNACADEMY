// Canonical Supabase Edge Function: account-delete
// Aligns mobile & web on the KVKK-compliant privacy_requests lifecycle:
//   - JWT verified at gateway (verify_jwt = true) and in code (own account only, zero IDOR)
//   - Normalized confirmation phrase ("HESABIMI SIL" / "HESABIMI SİL")
//   - Password re-authentication for email identities + AAL2 MFA check when enrolled
//   - Idempotent duplicate protection (409 ACCOUNT_DELETE_PENDING on active pending/in_review)
//   - Creates privacy_requests row via caller JWT (least privilege) + writes audit_logs via service_role
// eslint-disable-next-line import/no-unresolved -- Deno resolves the pinned URL import.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import {
  formatAccountDeleteLog,
  hasEmailIdentity,
  MAX_ACCOUNT_DELETE_BODY_BYTES,
  parseAccountDeleteRequest,
  parseAllowedOrigins,
  requiresMfaStepUp,
} from './validation.ts';

function buildCorsHeaders(allowedOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return headers;
}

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

async function handleRequest(request: Request): Promise<Response> {
  const rawOrigins = Deno.env.get('APP_WEB_ORIGINS') ?? Deno.env.get('APP_ORIGIN') ?? '';
  const allowedOrigins = parseAllowedOrigins(rawOrigins);
  const requestOrigin = request.headers.get('Origin')?.trim().replace(/\/+$/, '') ?? '';
  const source: 'web' | 'mobile' = requestOrigin ? 'web' : 'mobile';

  if (allowedOrigins.length === 0) {
    const cors = buildCorsHeaders(null);
    if (request.method === 'OPTIONS') return new Response(null, { status: 403, headers: cors });
    return jsonResponse(
      503,
      { error: { code: 'CONFIGURATION_ERROR', message: 'Servis yapılandırması eksik.' } },
      cors,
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
    const { error: passwordError } = await verifier.auth.signInWithPassword({
      email: user.email,
      password: parsed.password,
      options: parsed.captchaToken ? { captchaToken: parsed.captchaToken } : undefined,
    });
    if (passwordError) {
      console.warn(formatAccountDeleteLog({ outcome: 'reauth_failed', userId: user.id, source }));
      return jsonResponse(
        401,
        { error: { code: 'INVALID_PASSWORD', message: 'Parola doğrulanamadı.' } },
        cors,
      );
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

  const { data: inserted, error: insertError } = await userClient
    .from('privacy_requests')
    .insert({
      user_id: user.id,
      request_type: 'deletion',
      status: 'pending',
      details: emailIdentity
        ? 'Reauthenticated account deletion request.'
        : 'OAuth account deletion request pending authorized-team identity verification.',
    })
    .select('id')
    .single();

  if (insertError || !inserted?.id) {
    console.error(formatAccountDeleteLog({
      outcome: 'request_insert_failed',
      userId: user.id,
      source,
      errorCode: insertError?.code,
    }));
    return jsonResponse(
      500,
      { error: { code: 'ACCOUNT_DELETE_FAILED', message: 'Hesap silme talebi oluşturulamadı.' } },
      cors,
    );
  }

  // Audit log via service_role (requires additive GRANT INSERT ON public.audit_logs TO service_role).
  // Never swallow errors silently: log failure class without PII.
  const admin = createClient(url, serviceKey, { auth: authOptions });
  const { error: auditError } = await admin.from('audit_logs').insert({
    actor_id: user.id,
    action: 'auth.delete_account_requested',
    target_type: 'user',
    target_id: user.id,
    result: 'success',
    meta_json: {
      requestId: inserted.id,
      source,
      hasEmailIdentity: emailIdentity,
    },
  });

  if (auditError) {
    console.error(formatAccountDeleteLog({
      outcome: 'audit_insert_failed',
      userId: user.id,
      requestId: inserted.id,
      source,
      errorCode: auditError.code,
    }));
  } else {
    console.info(formatAccountDeleteLog({
      outcome: 'requested',
      userId: user.id,
      requestId: inserted.id,
      source,
    }));
  }

  return jsonResponse(
    200,
    {
      ok: true,
      mode: 'privacy_request',
      status: 'pending',
      requestId: inserted.id,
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
