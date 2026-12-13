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
 * Only a 4xx AuthApiError proves the provider refused before sending. Transport failures,
 * missing statuses and 5xx answers all leave delivery unknown, so the claim must stay held.
 */
export function classifySendError(error: unknown): 'definitive' | 'uncertain' | null {
  if (!error) return null;
  const raw = error as { name?: unknown; code?: unknown; status?: unknown };
  if (raw.name === 'AuthRetryableFetchError' || raw.name === 'AuthUnknownError') return 'uncertain';
  if (raw.code === 'FETCH_ERROR' || typeof raw.status !== 'number') return 'uncertain';
  return raw.status >= 400 && raw.status <= 499 ? 'definitive' : 'uncertain';
}
