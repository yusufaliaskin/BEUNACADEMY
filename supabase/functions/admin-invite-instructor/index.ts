// eslint-disable-next-line import/no-unresolved -- Deno resolves the pinned URL import.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import {
  CLAIM_ERROR_STATUS,
  classifyReleaseRpcResult,
  classifySendError,
  formatInviteAuditLog,
  parseInvitationIdRequest,
  planAfterReconciliation,
} from './validation.ts';
import { deliverInvitation } from './delivery.ts';

const allowedHeaders = 'authorization, x-client-info, apikey, content-type';

interface DeliveryClaim {
  readonly deliveryId: string;
  readonly email: string;
  readonly firstName: string | null;
  readonly lastName: string | null;
}

type ClaimAttempt =
  | { readonly kind: 'claimed'; readonly claim: DeliveryClaim }
  | { readonly kind: 'locked' }
  | { readonly kind: 'response'; readonly response: Response };

function result(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function handleRequest(request: Request): Promise<Response> {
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
  const actorId = identity.user.id;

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
    const parsed = parseInvitationIdRequest(body + decoder.decode());
    if (!parsed.ok) return json({ error: parsed.reason }, 400);
    invitationId = parsed.invitationId;
  } catch {
    return json({ error: 'invalid_body' }, 400);
  } finally {
    reader?.releaseLock();
  }

  const admin = createClient(url, serviceKey, { auth: authOptions });

  // The database checks the current admin role, then atomically claims this delivery and rate limit.
  async function claimDelivery(): Promise<ClaimAttempt> {
    const { data: claim, error: claimError } = await userClient.rpc(
      'admin_begin_instructor_invitation_delivery',
      { p_invitation_id: invitationId },
    );
    if (claimError?.code === '42501') {
      console.warn(formatInviteAuditLog({ outcome: 'claim_rejected', invitationId, actorId, errorCode: 'forbidden' }));
      return { kind: 'response', response: json({ error: 'forbidden' }, 403) };
    }
    if (claimError || !claim) {
      console.error(formatInviteAuditLog({ outcome: 'claim_rejected', invitationId, actorId, errorCode: 'invitation_unavailable' }));
      return { kind: 'response', response: json({ error: 'invitation_unavailable' }, 503) };
    }
    if (typeof claim.error === 'string') {
      if (claim.error === 'invite_delivery_unconfirmed') return { kind: 'locked' };
      const status = CLAIM_ERROR_STATUS.get(claim.error);
      if (status) {
        console.info(formatInviteAuditLog({ outcome: 'claim_rejected', invitationId, actorId, errorCode: claim.error }));
        return { kind: 'response', response: json({ error: claim.error }, status) };
      }
    }
    if (typeof claim.deliveryId !== 'string' || typeof claim.email !== 'string') {
      return { kind: 'response', response: json({ error: 'invitation_unavailable' }, 503) };
    }
    return {
      kind: 'claimed',
      claim: {
        deliveryId: claim.deliveryId,
        email: claim.email,
        firstName: typeof claim.firstName === 'string' ? claim.firstName : null,
        lastName: typeof claim.lastName === 'string' ? claim.lastName : null,
      },
    };
  }

  // A provider call can send mail even when its response or the later link is lost, so only a
  // provable pre-send refusal releases the claim; every other failure keeps it for reconciliation.
  // GoTrue throttles (429) inside the rolled-back invite transaction, so that send is provably
  // absent and reported as retryable rather than as a rejected address.
  async function deliver(claim: DeliveryClaim): Promise<Response> {
    let providerStatus: number | null = null;
    const outcome = await deliverInvitation(
      async () => {
        const { data, error } = await admin.auth.admin.inviteUserByEmail(claim.email, {
          redirectTo,
          data: {
            first_name: claim.firstName,
            last_name: claim.lastName,
            display_name: [claim.firstName, claim.lastName].join(' '),
            instructor_invitation_id: invitationId,
          },
        });
        providerStatus = typeof (error as { status?: unknown } | null)?.status === 'number'
          ? ((error as { status: number }).status)
          : (error ? null : 200);
        return {
          userId: error ? null : data?.user?.id ?? null,
          rejection: classifySendError(error),
        };
      },
      async (userId) => {
        const { data, error } = await admin.rpc('finish_instructor_invitation_delivery', {
          p_invitation_id: invitationId,
          p_delivery_id: claim.deliveryId,
          p_auth_user_id: userId,
          p_actor_id: actorId,
        });
        return !error && data === true;
      },
      async () => {
        const { data, error } = await admin.rpc('release_instructor_invitation_delivery', {
          p_invitation_id: invitationId,
          p_delivery_id: claim.deliveryId,
          p_actor_id: actorId,
        });
        return classifyReleaseRpcResult(error, data) === 'released';
      },
    );
    console.info(formatInviteAuditLog({
      outcome,
      invitationId,
      deliveryId: claim.deliveryId,
      actorId,
      providerStatus,
    }));
    if (outcome === 'invited') return json({ status: 'invited' }, 200);
    if (outcome === 'invite_released') return json({ error: 'invite_rejected' }, 409);
    if (outcome === 'invite_deferred') return json({ error: 'invite_rate_limited' }, 429);
    return json({ error: 'invite_delivery_unconfirmed' }, 409);
  }

  let attempt = await claimDelivery();
  if (attempt.kind === 'locked') {
    // 0061 reads the provider's own row, so it is the only authoritative way to lift a claim that an
    // earlier uncertain send left behind. Unproven evidence keeps the invitation locked.
    const { data: reconciled } = await userClient.rpc('admin_reconcile_instructor_invitation_delivery', {
      p_invitation_id: invitationId,
    });
    const action = planAfterReconciliation(reconciled);
    if (action === 'report_delivered') {
      console.info(formatInviteAuditLog({ outcome: 'reconcile_delivered', invitationId, actorId }));
      return json({ error: 'invitation_already_delivered' }, 409);
    }
    if (action === 'keep_locked') {
      console.warn(formatInviteAuditLog({ outcome: 'reconcile_locked', invitationId, actorId }));
      return json({ error: 'invite_delivery_unconfirmed' }, 409);
    }
    console.info(formatInviteAuditLog({ outcome: 'reconcile_retry', invitationId, actorId }));
    attempt = await claimDelivery();
  }
  if (attempt.kind === 'response') return attempt.response;
  if (attempt.kind !== 'claimed') return json({ error: 'invite_delivery_unconfirmed' }, 409);
  return deliver(attempt.claim);
}

Deno.serve(async (request) => {
  try {
    return await handleRequest(request);
  } catch {
    console.error(formatInviteAuditLog({ outcome: 'server_error' }));
    // Never surface runtime internals; an early env/auth failure yields the same client contract.
    return new Response(JSON.stringify({ error: 'server_error' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin' },
    });
  }
});
