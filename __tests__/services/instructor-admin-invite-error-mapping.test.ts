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

function repositoryWith(error: unknown) {
  const client = { functions: { invoke: async () => ({ data: null, error }) } };
  return new InstructorAdminRepository(client as never);
}

describe('instructor invitation delivery error contract', () => {
  it('reports a provably throttled send as retryable rather than as a failure', async () => {
    const result = await repositoryWith(functionError({ error: 'invite_rate_limited' })).resendInvitation(
      '123e4567-e89b-42d3-a456-426614174000',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('RATE_LIMIT');
    expect(result.error.retryable).toBe(true);
  });

  it('distinguishes a delivery that reconciliation proved landed', async () => {
    const result = await repositoryWith(functionError({ error: 'invitation_already_delivered' })).resendInvitation(
      '123e4567-e89b-42d3-a456-426614174000',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CONFLICT');
    expect(result.error.messageKey).toBe('studio.invitationAlreadyDelivered');
  });

  it('keeps an unproven delivery locked and non-retryable', async () => {
    const result = await repositoryWith(functionError({ error: 'invite_delivery_unconfirmed' })).resendInvitation(
      '123e4567-e89b-42d3-a456-426614174000',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CONFLICT');
    expect(result.error.retryable).toBe(false);
    expect(result.error.messageKey).toBe('studio.invitationDeliveryUnconfirmed');
  });

  it('falls back to the generic mapper when the body carries no token', async () => {
    const result = await repositoryWith(functionError({ message: 'boom' })).resendInvitation(
      '123e4567-e89b-42d3-a456-426614174000',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.messageKey).not.toBe('studio.invitationAlreadyDelivered');
  });

  it('survives an unreadable response context', async () => {
    const result = await repositoryWith({
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: { json: async () => { throw new Error('consumed'); } },
    }).resendInvitation('123e4567-e89b-42d3-a456-426614174000');
    expect(result.ok).toBe(false);
  });
});
