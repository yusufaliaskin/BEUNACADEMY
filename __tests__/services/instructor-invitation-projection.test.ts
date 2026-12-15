import { InstructorAdminRepository } from '@/features/studio/data/instructorAdminRepository';

const FULL = 'id,email,first_name,last_name,title,status,expires_at,created_at,delivery_id,delivery_requested_at,auth_user_id';
const LEGACY = 'id,email,first_name,last_name,title,status,expires_at,created_at';
const row = {
  id: 'inv-1', email: 'a@b.co', first_name: 'A', last_name: 'B', title: null, status: 'pending',
  expires_at: '2999-01-01T00:00:00.000Z', created_at: '2026-01-01T00:00:00.000Z',
};

function clientWith(responses: { data: unknown; error: unknown }[]) {
  const columns: string[] = [];
  const client = {
    from: () => ({
      select: (cols: string) => {
        columns.push(cols);
        return { order: async () => responses.shift() };
      },
    }),
  };
  return { client, columns };
}

describe('V19-04/V19-05 invitation delivery projection', () => {
  it('selects the durable delivery fields', async () => {
    const { client, columns } = clientWith([{
      data: [{ ...row, delivery_id: 'd1', delivery_requested_at: '2026-12-14T10:00:00.000Z', auth_user_id: 'u1' }],
      error: null,
    }]);
    const result = await new InstructorAdminRepository(client as never).listInvitations();
    expect(columns).toEqual([FULL]);
    expect(result.ok && result.data[0]).toMatchObject({ deliveryId: 'd1', authUserId: 'u1' });
  });

  it('degrades to the legacy projection only on undefined_column (hosted without 0037)', async () => {
    const { client, columns } = clientWith([
      { data: null, error: { code: '42703', message: 'column instructor_invitations.delivery_id does not exist' } },
      { data: [row], error: null },
    ]);
    const result = await new InstructorAdminRepository(client as never).listInvitations();
    expect(columns).toEqual([FULL, LEGACY]);
    expect(result.ok && result.data[0]).toMatchObject({ deliveryId: null, deliveryRequestedAt: null, authUserId: null });
  });

  it('does not mask other errors with the legacy projection', async () => {
    const { client, columns } = clientWith([{ data: null, error: { code: '42501', message: 'permission denied' } }]);
    const result = await new InstructorAdminRepository(client as never).listInvitations();
    expect(result.ok).toBe(false);
    expect(columns).toEqual([FULL]);
  });
});
