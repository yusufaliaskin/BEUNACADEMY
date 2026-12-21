import { AdminUsersRepository } from '@/features/studio/data/adminUsersRepository';

const rpc = jest.fn();
const repo = () => new AdminUsersRepository({ rpc } as never);

beforeEach(() => rpc.mockReset());

test('listUsers returns mapped summaries and propagates RPC errors', async () => {
  rpc.mockResolvedValueOnce({
    data: [{
      id: 'u1', email: 'a@b.tr', display_name: 'Ali', first_name: 'Ali', last_name: 'Veli',
      role: 'instructor', account_status: 'active', created_at: '2026-01-01', enrollment_count: 3,
    }],
    error: null,
  });
  const okRes = await repo().listUsers({});
  expect(okRes.ok && okRes.data[0]).toMatchObject({ id: 'u1', role: 'instructor', enrollmentCount: 3 });

  rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'forbidden' } });
  const errRes = await repo().listUsers({});
  expect(errRes.ok).toBe(false);
  expect(!errRes.ok && errRes.error.code).toBe('FORBIDDEN');
});

test('listUsers rejects malformed non-array payloads instead of returning empty []', async () => {
  rpc.mockResolvedValueOnce({ data: { unexpected: true }, error: null });
  const res = await repo().listUsers({});
  expect(res.ok).toBe(false);
});

test('getUserDetail rejects missing profile payload instead of synthesizing defaults', async () => {
  rpc.mockResolvedValueOnce({ data: { email: 'a@b.tr' }, error: null });
  const res = await repo().getUserDetail('u1');
  expect(res.ok).toBe(false);
  expect(!res.ok && res.error.code).toBe('NOT_FOUND');
});

test('getUserDetail maps RPC errors cleanly', async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: '28000', message: 'auth required' } });
  const res = await repo().getUserDetail('u1');
  expect(res.ok).toBe(false);
  expect(!res.ok && res.error.code).toBe('AUTH_REQUIRED');
});

test('mutations return typed errors on failure and preserve values on success', async () => {
  rpc.mockResolvedValueOnce({ data: true, error: null });
  expect(await repo().setAccountStatus('u1', 'suspended')).toEqual({ ok: true, data: true });

  rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'forbidden' } });
  const revokeErr = await repo().revokeInstructor('u1');
  expect(!revokeErr.ok && revokeErr.error.code).toBe('FORBIDDEN');

  rpc.mockResolvedValueOnce({ data: 'instructor', error: null });
  expect(await repo().promoteInstructor('a@b.tr')).toEqual({ ok: true, data: 'instructor' });
});

test.each(['', '   ', 'not-an-email', 'missing-domain@'])(
  'promoteInstructor rejects invalid email %p before calling RPC',
  async (invalid) => {
    const res = await repo().promoteInstructor(invalid);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('VALIDATION');
    expect(rpc).not.toHaveBeenCalled();
  },
);

test('promoteInstructor trims and lowercases valid email before RPC', async () => {
  rpc.mockResolvedValueOnce({ data: 'instructor', error: null });
  const res = await repo().promoteInstructor('  Ali@Beun.Edu.TR  ');
  expect(res).toEqual({ ok: true, data: 'instructor' });
  expect(rpc).toHaveBeenCalledWith('admin_promote_instructor', { p_email: 'ali@beun.edu.tr' });
});
