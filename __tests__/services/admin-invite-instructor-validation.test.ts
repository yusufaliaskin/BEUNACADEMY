import {
  CLAIM_ERROR_STATUS,
  classifyReleaseResult,
  classifyReleaseRpcResult,
  classifySendError,
  formatInviteAuditLog,
  isReleaseRpcMissing,
  parseInvitationIdRequest,
  planAfterReconciliation,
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
      invite_delivery_unconfirmed: 409,
      invitation_already_delivered: 409,
    });
  });

  it('classifies release RPC results and treats unknown payloads as unavailable', () => {
    expect(classifyReleaseResult({ released: true, reason: 'released' })).toBe('released');
    expect(classifyReleaseResult({ released: false, reason: 'claim_mismatch' })).toBe('claim_mismatch');
    expect(classifyReleaseResult({ released: false, reason: 'not_pending' })).toBe('not_pending');
    expect(classifyReleaseResult({ released: false, reason: 'not_found' })).toBe('not_found');
    expect(classifyReleaseResult(null)).toBe('unavailable');
    expect(classifyReleaseResult('released')).toBe('unavailable');
    expect(classifyReleaseResult({ reason: 42 })).toBe('unavailable');
    expect(classifyReleaseResult({})).toBe('unavailable');
  });

  it('detects a missing release RPC (PGRST202) without treating other errors as missing', () => {
    expect(isReleaseRpcMissing({ code: 'PGRST202' })).toBe(true);
    expect(isReleaseRpcMissing({ code: '42501' })).toBe(false);
    expect(isReleaseRpcMissing(null)).toBe(false);
    expect(isReleaseRpcMissing(undefined)).toBe(false);
  });

  it('routes a transport error to unavailable and a missing rpc to its own reason', () => {
    expect(classifyReleaseRpcResult({ code: 'PGRST202' }, null)).toBe('rpc_missing');
    expect(classifyReleaseRpcResult({ code: '42501' }, { reason: 'released' })).toBe('unavailable');
    expect(classifyReleaseRpcResult(null, { released: true, reason: 'released' })).toBe('released');
    expect(classifyReleaseRpcResult(null, null)).toBe('unavailable');
  });

  it('treats provider refusals that provably precede creation as definitive', () => {
    expect(classifySendError(null)).toBeNull();
    expect(classifySendError(undefined)).toBeNull();
    expect(classifySendError({ name: 'AuthApiError', status: 422 })).toBe('definitive');
    expect(classifySendError({ name: 'AuthApiError', status: 400 })).toBe('definitive');
    expect(classifySendError({ name: 'AuthApiError', status: 401 })).toBe('definitive');
    expect(classifySendError({ name: 'AuthApiError', status: 403 })).toBe('definitive');
    expect(classifySendError({ name: 'AuthApiError', status: 404 })).toBe('definitive');
    expect(classifySendError({ name: 'AuthApiError', status: 413 })).toBe('definitive');
    expect(classifySendError({ name: 'AuthApiError', status: 429 })).not.toBe('definitive');
    expect(classifySendError({ name: 'AuthApiError', status: 408 })).not.toBe('definitive');
    expect(classifySendError({ name: 'AuthApiError', status: 500 })).toBe('uncertain');
    expect(classifySendError({ name: 'AuthRetryableFetchError', status: 0 })).toBe('uncertain');
    expect(classifySendError({ name: 'AuthUnknownError' })).toBe('uncertain');
    expect(classifySendError({ code: 'FETCH_ERROR' })).toBe('uncertain');
    expect(classifySendError({ message: 'network down' })).toBe('uncertain');
    expect(classifySendError('invite failed')).toBe('uncertain');
  });

  it('separates a lost request (408) from a rate limit the provider rolled back (429)', () => {
    expect(classifySendError({ name: 'AuthApiError', status: 408 })).toBe('uncertain');
    expect(classifySendError({ name: 'AuthApiError', status: 429 })).toBe('deferred');
    expect(classifySendError({ name: 'AuthApiError', status: 503 })).toBe('uncertain');
    expect(classifySendError({ name: 'AuthRetryableFetchError', status: 429 })).toBe('uncertain');
  });

});

describe('admin-invite-instructor uncertain-outcome reconciliation', () => {
  it('retries the claim only when reconciliation proved the send did not land', () => {
    expect(planAfterReconciliation({ outcome: 'not_delivered' })).toBe('retry_claim');
    expect(planAfterReconciliation({ outcome: 'existing_account' })).toBe('retry_claim');
    expect(planAfterReconciliation({ outcome: 'delivered' })).toBe('report_delivered');
  });

  it('keeps the claim locked for every unproven or inert reconcile result', () => {
    expect(planAfterReconciliation({ outcome: 'reconcile_too_soon' })).toBe('keep_locked');
    expect(planAfterReconciliation({ outcome: 'nothing_to_reconcile' })).toBe('keep_locked');
    expect(planAfterReconciliation({ outcome: 'not_found' })).toBe('keep_locked');
    expect(planAfterReconciliation(null)).toBe('keep_locked');
    expect(planAfterReconciliation(undefined)).toBe('keep_locked');
    expect(planAfterReconciliation({})).toBe('keep_locked');
    expect(planAfterReconciliation('delivered')).toBe('keep_locked');
  });
});

describe('admin-invite-instructor structured logging', () => {
  it('emits only non-PII operational fields', () => {
    const raw = formatInviteAuditLog({
      outcome: 'invited',
      invitationId: VALID,
      deliveryId: 'del-123',
      actorId: 'actor-456',
      providerStatus: 200,
    });
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed).toEqual({
      fn: 'admin-invite-instructor',
      outcome: 'invited',
      invitationId: VALID,
      deliveryId: 'del-123',
      actorId: 'actor-456',
      providerStatus: 200,
    });
  });

  it('omits undefined optional fields cleanly', () => {
    const parsed = JSON.parse(formatInviteAuditLog({ outcome: 'server_error' })) as Record<string, unknown>;
    expect(parsed).toEqual({
      fn: 'admin-invite-instructor',
      outcome: 'server_error',
    });
  });
});
