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
]);
