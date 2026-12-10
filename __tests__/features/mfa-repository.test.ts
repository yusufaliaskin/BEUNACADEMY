import { SupabaseMfaRepository } from '@/features/settings/data/mfaRepository';
import { getSupabaseClient } from '@/services/supabase/client';

jest.mock('@/services/supabase/client', () => ({ getSupabaseClient: jest.fn() }));

function setup(mfa: Record<string, jest.Mock>) {
  jest.mocked(getSupabaseClient).mockReturnValue({
    ok: true,
    data: { auth: { mfa } } as unknown as Extract<ReturnType<typeof getSupabaseClient>, { ok: true }>['data'],
  });
  return new SupabaseMfaRepository();
}

it('maps the enrolled TOTP factors', async () => {
  const repo = setup({
    listFactors: jest.fn().mockResolvedValue({
      data: { totp: [{ id: 'factor-1', status: 'verified', friendly_name: 'Telefon' }] },
      error: null,
    }),
  });
  await expect(repo.listFactors()).resolves.toEqual([
    { id: 'factor-1', status: 'verified', friendlyName: 'Telefon' },
  ]);
});

it('fails with a safe message when the factor list cannot be read', async () => {
  const repo = setup({ listFactors: jest.fn().mockResolvedValue({ data: null, error: { message: 'boom' } }) });
  await expect(repo.listFactors()).rejects.toMatchObject({ safeMessage: 'Doğrulama faktörleri yüklenemedi.' });
});

it('challenges and verifies with the trimmed code', async () => {
  const verify = jest.fn().mockResolvedValue({ data: {}, error: null });
  const repo = setup({
    challenge: jest.fn().mockResolvedValue({ data: { id: 'challenge-1' }, error: null }),
    verify,
  });
  await expect(repo.verifyTotp('factor-1', ' 123456 ')).resolves.toBeUndefined();
  expect(verify).toHaveBeenCalledWith({ factorId: 'factor-1', challengeId: 'challenge-1', code: '123456' });
});

it('rejects a failed verification without leaking the provider error', async () => {
  const repo = setup({
    challenge: jest.fn().mockResolvedValue({ data: { id: 'challenge-1' }, error: null }),
    verify: jest.fn().mockResolvedValue({ data: null, error: { message: 'invalid code' } }),
  });
  await expect(repo.verifyTotp('factor-1', '000000')).rejects.toMatchObject({ safeMessage: 'Kod doğrulanamadı.' });
});

it('rejects when the factor cannot be removed', async () => {
  const repo = setup({ unenroll: jest.fn().mockResolvedValue({ error: { message: 'nope' } }) });
  await expect(repo.unenrollTotp('factor-1')).rejects.toMatchObject({ safeMessage: 'Faktör kaldırılamadı.' });
});
