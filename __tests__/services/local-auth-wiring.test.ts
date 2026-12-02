import { Platform } from 'react-native';
import { createAppServices } from '@/services/integration';

it('restores a local session through the explicitly enabled web authority', async () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: null }) });
  const services = createAppServices({ env: { NODE_ENV: 'development', EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY: '1' } });
  try {
    expect(await services.auth.getSessionSnapshot?.()).toEqual({ ok: true, data: null });
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({ credentials: 'same-origin' }));
    expect((global.fetch as jest.Mock).mock.contexts[0]).toBe(globalThis);
    expect(services.localLearning).toBeDefined();
  } finally {
    await services.dispose();
    global.fetch = originalFetch;
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  }
});

it('fails social sign-in closed and routes recovery codes through the local authority', async () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  const originalFetch = global.fetch;
  const services = createAppServices({ env: { NODE_ENV: 'development', EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY: '1' } });
  try {
    const provider = await services.auth.signInWithProvider?.('google');
    expect(provider).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });

    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200, json: async () => ({ data: { delivery: 'development', code: 'AB23CD45' } }),
    });
    const started = await services.auth.beginPasswordRecovery?.(' Student@Beun.Edu.Tr ');
    expect(started).toEqual({ ok: true, data: { delivery: 'development', code: 'AB23CD45' } });
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/auth/recovery/request',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ email: 'student@beun.edu.tr' }) }),
    );
  } finally {
    await services.dispose();
    global.fetch = originalFetch;
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  }
});
