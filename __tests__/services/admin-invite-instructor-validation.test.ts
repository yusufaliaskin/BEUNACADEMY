import {
  CLAIM_ERROR_STATUS,
  parseInvitationIdRequest,
} from '../../supabase/functions/admin-invite-instructor/validation';

const VALID = '123e4567-e89b-42d3-a456-426614174000';

describe('admin-invite-instructor request validation', () => {
  it('accepts a well-formed invitation id', () => {
    expect(parseInvitationIdRequest(JSON.stringify({ invitationId: VALID }))).toEqual({
      ok: true,
      invitationId: VALID,
    });
    expect(parseInvitationIdRequest(JSON.stringify({ invitationId: VALID.toUpperCase() }))).toEqual({
      ok: true,
      invitationId: VALID.toUpperCase(),
    });
  });

  it('classifies malformed JSON and malformed identifiers distinctly', () => {
    expect(parseInvitationIdRequest('{not json')).toEqual({ ok: false, reason: 'invalid_body' });
    expect(parseInvitationIdRequest('')).toEqual({ ok: false, reason: 'invalid_body' });
    expect(parseInvitationIdRequest(JSON.stringify({}))).toEqual({ ok: false, reason: 'invalid_invitation_id' });
    expect(parseInvitationIdRequest(JSON.stringify({ invitationId: 'abc' }))).toEqual({
      ok: false,
      reason: 'invalid_invitation_id',
    });
    expect(parseInvitationIdRequest(JSON.stringify({ invitationId: `${VALID}-x` }))).toEqual({
      ok: false,
      reason: 'invalid_invitation_id',
    });
    expect(parseInvitationIdRequest(JSON.stringify({ invitationId: 42 }))).toEqual({
      ok: false,
      reason: 'invalid_invitation_id',
    });
    expect(parseInvitationIdRequest('null')).toEqual({ ok: false, reason: 'invalid_invitation_id' });
  });

  it('maps database claim errors to the documented HTTP statuses', () => {
    expect(Object.fromEntries(CLAIM_ERROR_STATUS)).toEqual({
      invitation_not_found: 404,
      invitation_not_pending: 409,
      invitation_expired: 410,
      invite_rate_limited: 429,
      existing_account_use_promotion: 409,
    });
  });
});
