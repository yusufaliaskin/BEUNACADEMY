import { InstructorAdminRepository } from '@/features/studio/data/instructorAdminRepository';

// supabase-js exposes the Edge Function body only through error.context (the Response), proven in
// packages/core/functions-js/src/types.ts, so the repository must read the token there.
function functionError(body: unknown) {
  return {
    name: 'FunctionsHttpError',
    message: 'Edge Function returned a non-2xx status code',
    context: { json: async () => body },
  };
}

// resendInvitation now reads the authoritative delivery claim before touching the non-idempotent
// send, so the default stub returns a row with no live claim and the send proceeds unchanged.
function repositoryWith(error: unknown, claimRow: Record<string, unknown> | null = {
  id: 'inv-1', status: 'pending', delivery_id: null,
}) {
  const client = {
    functions: { invoke: async () => ({ data: null, error }) },
    from: () => ({ select: () => ({ eq: async () => ({ data: claimRow ? [claimRow] : [], error: null }) }) }),
  };
  return new InstructorAdminRepository(client as never);
}

function rpcClient(rpcResult: { data: unknown; error: unknown }) {
  const client = {
    rpc: async () => rpcResult,
    from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }), order: async () => ({ data: [], error: null }) }) }),
    functions: { invoke: async () => ({ data: null, error: null }) },
  };
  return new InstructorAdminRepository(client as never);
}

const INV = '123e4567-e89b-42d3-a456-426614174000';

describe('instructor invitation delivery error contract', () => {
  it('reports a provably throttled send as retryable rather than as a failure', async () => {
    const result = await repositoryWith(functionError({ error: 'invite_rate_limited' })).resendInvitation(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('RATE_LIMIT');
    expect(result.error.retryable).toBe(true);
  });

  it('distinguishes a delivery that reconciliation proved landed', async () => {
    const result = await repositoryWith(functionError({ error: 'invitation_already_delivered' })).resendInvitation(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CONFLICT');
    expect(result.error.messageKey).toBe('studio.invitationAlreadyDelivered');
  });

  it('keeps an unproven delivery locked and non-retryable', async () => {
    const result = await repositoryWith(functionError({ error: 'invite_delivery_unconfirmed' })).resendInvitation(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CONFLICT');
    expect(result.error.retryable).toBe(false);
    expect(result.error.messageKey).toBe('studio.invitationDeliveryUnconfirmed');
  });

  it('falls back to the generic mapper when the body carries no token', async () => {
    const result = await repositoryWith(functionError({ message: 'boom' })).resendInvitation(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.messageKey).not.toBe('studio.invitationAlreadyDelivered');
  });

  it('survives an unreadable response context', async () => {
    const result = await repositoryWith({
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: { json: async () => { throw new Error('consumed'); } },
    }).resendInvitation(INV);
    expect(result.ok).toBe(false);
  });
});

describe('invitation delivery lifecycle — durable row contract', () => {
  it('carries delivery_id, delivery_requested_at and auth_user_id through listInvitations', async () => {
    const client = {
      from: () => ({ select: () => ({ order: async () => ({
        data: [{
          id: INV, email: 'a@b.co', first_name: 'A', last_name: 'B', title: null,
          status: 'pending', expires_at: '2999-01-01T00:00:00.000Z', created_at: '2026-01-01T00:00:00.000Z',
          delivery_id: 'del-77', delivery_requested_at: '2026-12-14T10:00:00.000Z', auth_user_id: null,
        }],
        error: null,
      }) }) }),
    };
    const result = await new InstructorAdminRepository(client as never).listInvitations();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const entry = result.data[0];
    if (!entry) throw new Error('expected one invitation row');
    expect(entry.deliveryId).toBe('del-77');
    expect(entry.deliveryRequestedAt).toBe('2026-12-14T10:00:00.000Z');
    expect(entry.authUserId).toBeNull();
  });
});

describe('invitation delivery lifecycle — reconcile via the 0061 RPC', () => {
  it('maps a delivered outcome to success and exposes the auth user', async () => {
    const result = await rpcClient({ data: { outcome: 'delivered', authUserId: 'u-9' }, error: null })
      .reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.kind).toBe('success');
    if (result.data.kind === 'success') expect(result.data.authUserId).toBe('u-9');
  });

  it('maps not_delivered to a definitive failure that permits a fresh send', async () => {
    const result = await rpcClient({ data: { outcome: 'not_delivered', previousDeliveryId: 'del-77' }, error: null })
      .reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.kind).toBe('definitiveFailure');
    if (result.data.kind === 'definitiveFailure') expect(result.data.previousDeliveryId).toBe('del-77');
  });

  it('maps reconcile_too_soon to a deferred failure carrying the live delivery id', async () => {
    const result = await rpcClient({ data: { outcome: 'reconcile_too_soon', deliveryId: 'del-77' }, error: null })
      .reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.kind).toBe('deferred');
    if (result.data.kind === 'deferred') expect(result.data.deliveryId).toBe('del-77');
  });

  it('maps existing_account to an uncertain outcome (resend must stay refused)', async () => {
    const result = await rpcClient({ data: { outcome: 'existing_account', authUserId: 'u-9' }, error: null })
      .reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.kind).toBe('uncertain');
  });

  it('maps nothing_to_reconcile (pending, no live claim) to a definitive failure that permits a fresh send', async () => {
    const result = await rpcClient({ data: { outcome: 'nothing_to_reconcile' }, error: null })
      .reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.kind).toBe('definitiveFailure');
  });

  it('gives a terminal invitation its own noLongerPending outcome, never definitiveFailure', async () => {
    // 0061 returns not_pending for an accepted/revoked/expired row. definitiveFailure means "a fresh
    // send is safe" to the UI, so collapsing a terminal row into it invites re-inviting a real user.
    const result = await rpcClient({ data: { outcome: 'not_pending' }, error: null })
      .reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.kind).toBe('noLongerPending');
    expect(result.data.kind).not.toBe('definitiveFailure');
  });

  it('surfaces a missing invitation as a NOT_FOUND error, never a synthetic success', async () => {
    const result = await rpcClient({ data: { outcome: 'not_found' }, error: null }).reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('NOT_FOUND');
    expect(result.error.messageKey).toBe('studio.invitationNotFound');
  });

  it('preserves the 42501 non-admin rejection from the RPC', async () => {
    const result = await rpcClient({ data: null, error: { code: '42501', message: 'admin_required' } })
      .reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('FORBIDDEN');
  });

  it('refuses to invent an outcome for an unrecognised RPC token', async () => {
    const result = await rpcClient({ data: { outcome: 'zzz' }, error: null }).reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(false);
  });

  it('does not swallow a transport error from the reconcile RPC', async () => {
    const result = await rpcClient({ data: null, error: { message: 'failed to fetch' } })
      .reconcileInvitationDelivery(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('NETWORK');
  });
});

describe('invitation delivery lifecycle — blind resend refusal', () => {
  it('refuses a resend while a delivery claim is still unproven, without sending', async () => {
    const invoke = jest.fn(async () => ({ data: null, error: null }));
    const client = {
      functions: { invoke },
      from: () => ({ select: () => ({ eq: async () => ({
        data: [{ id: INV, status: 'pending', delivery_id: 'del-77' }], error: null,
      }) }) }),
    };
    const result = await new InstructorAdminRepository(client as never).resendInvitation(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CONFLICT');
    expect(result.error.retryable).toBe(false);
    expect(result.error.messageKey).toBe('studio.invitationDeliveryUnconfirmed');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('allows a resend once the claim has been cleared by reconciliation', async () => {
    const invoke = jest.fn(async () => ({ data: null, error: null }));
    const client = {
      functions: { invoke },
      from: () => ({ select: () => ({ eq: async () => ({
        data: [{ id: INV, status: 'pending', delivery_id: null }], error: null,
      }) }) }),
    };
    const result = await new InstructorAdminRepository(client as never).resendInvitation(INV);
    expect(result.ok).toBe(true);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('refuses (fail closed) when the claim row is empty or RLS-hidden, without sending', async () => {
    // Whether the row is absent or hidden is a server decision; the client must not guess and fire
    // the non-idempotent send. V19-61: previously data:[] fell through to functions.invoke silently.
    const invoke = jest.fn(async () => ({ data: null, error: null }));
    const client = {
      functions: { invoke },
      from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }),
    };
    const result = await new InstructorAdminRepository(client as never).resendInvitation(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CONFLICT');
    expect(result.error.retryable).toBe(false);
    expect(result.error.messageKey).toBe('studio.invitationDeliveryUnconfirmed');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('fails closed with a clear schema-not-migrated reason when the claim read hits a missing column', async () => {
    // V19-59: hosted lacks delivery_id until 0037 ships. PostgREST rejects the unknown column, and
    // that must read as an explicit "claim schema unavailable → resend locked", not an opaque UNKNOWN.
    const invoke = jest.fn(async () => ({ data: null, error: null }));
    const client = {
      functions: { invoke },
      from: () => ({ select: () => ({ eq: async () => ({
        data: null,
        error: { code: '42703', message: 'column instructor_invitations.delivery_id does not exist' },
      }) }) }),
    };
    const result = await new InstructorAdminRepository(client as never).resendInvitation(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CONFLICT');
    expect(result.error.retryable).toBe(false);
    expect(result.error.messageKey).toBe('studio.invitationClaimSchemaUnavailable');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('still propagates a genuine (non-schema) read error without sending', async () => {
    const invoke = jest.fn(async () => ({ data: null, error: null }));
    const client = {
      functions: { invoke },
      from: () => ({ select: () => ({ eq: async () => ({ data: null, error: { message: 'failed to fetch' } }) }) }),
    };
    const result = await new InstructorAdminRepository(client as never).resendInvitation(INV);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('NETWORK');
    expect(invoke).not.toHaveBeenCalled();
  });
});
