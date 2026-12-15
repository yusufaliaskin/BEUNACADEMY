const INVITATION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type InvitationIdParse =
  | { readonly ok: true; readonly invitationId: string }
  | { readonly ok: false; readonly reason: 'invalid_body' | 'invalid_invitation_id' };

/** Validates the size-bounded request body: a JSON object carrying exactly one UUID. */
export function parseInvitationIdRequest(body: string): InvitationIdParse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, reason: 'invalid_body' };
  }
  const invitationId = (parsed as { invitationId?: unknown } | null)?.invitationId;
  if (typeof invitationId !== 'string' || !INVITATION_ID_PATTERN.test(invitationId)) {
    return { ok: false, reason: 'invalid_invitation_id' };
  }
  return { ok: true, invitationId };
}

/** DB claim error codes mapped to the HTTP status the client contract expects. */
export const CLAIM_ERROR_STATUS: ReadonlyMap<string, number> = new Map([
  ['invitation_not_found', 404],
  ['invitation_not_pending', 409],
  ['invitation_expired', 410],
  ['invite_rate_limited', 429],
  ['existing_account_use_promotion', 409],
  ['invite_delivery_unconfirmed', 409],
  ['invitation_already_delivered', 409],
]);

/** Reasons returned by release_instructor_invitation_delivery plus local failure. */
export type ReleaseReason =
  | 'released'
  | 'claim_mismatch'
  | 'not_pending'
  | 'not_found'
  | 'rpc_missing'
  | 'unavailable';

const RELEASE_REASONS: ReadonlySet<string> = new Set([
  'released',
  'claim_mismatch',
  'not_pending',
  'not_found',
]);

/** Normalizes the release RPC payload; anything unexpected is treated as unavailable (no retry). */
export function classifyReleaseResult(data: unknown): ReleaseReason {
  const reason = (data as { reason?: unknown } | null)?.reason;
  return typeof reason === 'string' && RELEASE_REASONS.has(reason)
    ? (reason as ReleaseReason)
    : 'unavailable';
}

/** PostgREST reports an unknown RPC as PGRST202 before the release migration is deployed. */
export function isReleaseRpcMissing(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'PGRST202';
}

/** RPC transport errors and payload reasons share one classification. */
export function classifyReleaseRpcResult(error: unknown, data: unknown): ReleaseReason {
  if (isReleaseRpcMissing(error)) return 'rpc_missing';
  if (error) return 'unavailable';
  return classifyReleaseResult(data);
}

/**
 * Provider verdicts for a failed send, grounded in the GoTrue invite contract
 * (internal/api/invite.go, internal/api/mail.go): user creation, the audit entry and
 * sendInvite share one database transaction, so a handler-level 4xx — invalid address,
 * missing admin scope, duplicate confirmed address (422, not 409) — rolls back and provably
 * sent nothing. 429 is GoTrue's pre-send rate limiter (or an edge throttle), so it also
 * proves no send, but the same request may be delivered after the window, hence its own
 * class. 408 and any 5xx can follow a committed send, so the outcome stays unknown.
 */
export type SendRejection = 'definitive' | 'deferred' | 'uncertain';

export function classifySendError(error: unknown): SendRejection | null {
  if (!error) return null;
  const raw = error as { name?: unknown; code?: unknown; status?: unknown };
  if (raw.name === 'AuthRetryableFetchError' || raw.name === 'AuthUnknownError') return 'uncertain';
  if (raw.code === 'FETCH_ERROR' || typeof raw.status !== 'number') return 'uncertain';
  if (raw.status === 408) return 'uncertain';
  if (raw.status === 429) return 'deferred';
  return raw.status >= 400 && raw.status <= 499 ? 'definitive' : 'uncertain';
}

/**
 * 0061 reads the provider's own row, so its outcome is the only evidence that can lift a claim left
 * by an uncertain send. Anything other than a proven absence must keep the claim locked.
 */
export type ReconcileAction = 'retry_claim' | 'report_delivered' | 'keep_locked';

export function planAfterReconciliation(data: unknown): ReconcileAction {
  const outcome = typeof data === 'object' && data !== null
    ? (data as { outcome?: unknown }).outcome
    : undefined;
  if (outcome === 'not_delivered' || outcome === 'existing_account') return 'retry_claim';
  if (outcome === 'delivered') return 'report_delivered';
  return 'keep_locked';
}

export type InviteLogOutcome =
  | 'invited'
  | 'invite_released'
  | 'invite_deferred'
  | 'invite_release_failed'
  | 'invite_delivery_unconfirmed'
  | 'claim_rejected'
  | 'reconcile_delivered'
  | 'reconcile_locked'
  | 'reconcile_retry'
  | 'server_error';

export interface InviteAuditLogInput {
  readonly outcome: InviteLogOutcome;
  readonly invitationId?: string;
  readonly deliveryId?: string;
  readonly actorId?: string;
  readonly providerStatus?: number | null;
  readonly errorCode?: string;
}

/**
 * Formats a structured, PII-free log line for Edge Function observability.
 * Never accepts or emits email, name, token, redirect URL, or secret values.
 */
export function formatInviteAuditLog(input: InviteAuditLogInput): string {
  return JSON.stringify({
    fn: 'admin-invite-instructor',
    outcome: input.outcome,
    ...(input.invitationId ? { invitationId: input.invitationId } : {}),
    ...(input.deliveryId ? { deliveryId: input.deliveryId } : {}),
    ...(input.actorId ? { actorId: input.actorId } : {}),
    ...(typeof input.providerStatus === 'number' ? { providerStatus: input.providerStatus } : {}),
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
  });
}
