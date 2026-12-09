// eslint-disable-next-line import/no-unresolved -- Deno resolves the pinned URL import.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const allowedHeaders = 'authorization, x-client-info, apikey, content-type';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function result(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

const claimErrors = new Map([
  ['invitation_not_found', 404],
  ['invitation_not_pending', 409],
  ['invitation_expired', 410],
  ['invite_rate_limited', 429],
  ['existing_account_use_promotion', 409],
]);

Deno.serve(async (request) => {
  const origin = request.headers.get('Origin');
  const allowedOrigins = (Deno.env.get('APP_WEB_ORIGINS') ?? '').split(',').map((value) => value.trim());
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': allowedHeaders,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  const json = (body: unknown, status: number) => result(body, status, headers);
  if (origin) {
    if (!allowedOrigins.includes(origin)) return json({ error: 'origin_forbidden' }, 403);
    headers['Access-Control-Allow-Origin'] = origin;
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const redirectTo = Deno.env.get('APP_AUTH_REDIRECT_URL');
  if (!url || !anonKey || !serviceKey || !redirectTo) {
    return json({ error: 'server_not_configured' }, 503);
  }

  const authorization = request.headers.get('Authorization') ?? '';
  const token = /^Bearer ([^\s]+)$/i.exec(authorization)?.[1];
  if (!token) return json({ error: 'unauthorized' }, 401);

  const authOptions = { autoRefreshToken: false, persistSession: false };
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: authOptions,
  });
  const { data: identity, error: identityError } = await userClient.auth.getUser(token);
  if (identityError || !identity.user) return json({ error: 'unauthorized' }, 401);

  // The request contains a UUID only. Bound the body before parsing.
  const reader = request.body?.getReader();
  let invitationId: string;
  try {
    if (!reader) return json({ error: 'invalid_body' }, 400);
    const decoder = new TextDecoder();
    let body = '';
    let bytes = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1024) {
        await reader.cancel();
        return json({ error: 'invalid_body' }, 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    const parsed = JSON.parse(body + decoder.decode());
    if (typeof parsed?.invitationId !== 'string' || !uuidPattern.test(parsed.invitationId)) {
      return json({ error: 'invalid_invitation_id' }, 400);
    }
    invitationId = parsed.invitationId;
  } catch {
    return json({ error: 'invalid_body' }, 400);
  } finally {
    reader?.releaseLock();
  }

  // The database checks the current admin role, then atomically claims this delivery and rate limit.
  const { data: claim, error: claimError } = await userClient.rpc(
    'admin_begin_instructor_invitation_delivery',
    { p_invitation_id: invitationId },
  );
  if (claimError?.code === '42501') return json({ error: 'forbidden' }, 403);
  if (claimError || !claim) return json({ error: 'invitation_unavailable' }, 503);
  if (claimErrors.has(claim.error)) return json({ error: claim.error }, claimErrors.get(claim.error)!);
  if (typeof claim.deliveryId !== 'string' || typeof claim.email !== 'string') {
    return json({ error: 'invitation_unavailable' }, 503);
  }

  const admin = createClient(url, serviceKey, { auth: authOptions });
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(claim.email, {
    redirectTo,
    data: {
      first_name: claim.firstName,
      last_name: claim.lastName,
      display_name: [claim.firstName, claim.lastName].join(' '),
      instructor_invitation_id: invitationId,
    },
  });
  if (inviteError?.code === 'email_exists') return json({ error: 'existing_account_use_promotion' }, 409);
  if (inviteError?.status === 429) return json({ error: 'invite_rate_limited' }, 429);
  if (inviteError || !invited.user) return json({ error: 'invite_delivery_failed' }, 502);

  const { data: linked, error: linkError } = await admin.rpc('finish_instructor_invitation_delivery', {
    p_invitation_id: invitationId,
    p_delivery_id: claim.deliveryId,
    p_auth_user_id: invited.user.id,
    p_actor_id: identity.user.id,
  });
  if (linkError) return json({ error: 'invite_delivery_unconfirmed' }, 502);
  if (linked !== true) return json({ error: 'invitation_not_pending' }, 409);

  return json({ status: 'invited' }, 200);
});
