import { AppError } from '@/contracts/errors';
import { createAppServices } from '@/services/integration/appServices';
import { getSupabaseTransportEpoch } from '@/services/supabase/client';

describe('AppServices account isolation, cache eviction & query retry policy', () => {
  it('clears private non-account QueryClient keys and bumps transport epoch on account switch while keeping public catalog', async () => {
    const services = createAppServices();
    const qc = services.queryClient;

    try {
      await services.transitionAccount('user-a');
      const epochBefore = getSupabaseTransportEpoch();

      // Account-scoped and private/role-scoped query keys belonging to User A.
      qc.setQueryData(['account', 'user-a', 'profile'], { id: 'user-a' });
      qc.setQueryData(['studio', 'students'], [{ id: 'student-1' }]);
      qc.setQueryData(['quiz-history', 'user-a'], [{ attemptId: 'att-1' }]);
      qc.setQueryData(['quiz-practice', 'quiz', 'user-a', 'q1'], { id: 'q1' });
      qc.setQueryData(['learning-paths', 'mine', 'user-a'], [{ id: 'path-1' }]);
      qc.setQueryData(['mini-projects', 'mine', 'user-a'], [{ id: 'proj-1' }]);
      qc.setQueryData(['announcements', 'feed', 'user-a'], [{ id: 'ann-1' }]);
      qc.setQueryData(['catalog-browse', 'supabase', 'user-a', 'categories'], [{ slug: 'ai' }]);

      // Public/shared keys should survive account switches.
      qc.setQueryData(['auth', 'sign-in-providers'], ['google']);
      qc.setQueryData(['legal', 'published'], [{ id: 'terms' }]);
      qc.setQueryData(['catalog-browse', 'public', 'categories'], [{ slug: 'ai' }]);

      await services.transitionAccount('user-b');

      expect(getSupabaseTransportEpoch()).toBeGreaterThan(epochBefore);
      expect(qc.getQueryData(['account', 'user-a', 'profile'])).toBeUndefined();
      expect(qc.getQueryData(['studio', 'students'])).toBeUndefined();
      expect(qc.getQueryData(['quiz-history', 'user-a'])).toBeUndefined();
      expect(qc.getQueryData(['quiz-practice', 'quiz', 'user-a', 'q1'])).toBeUndefined();
      expect(qc.getQueryData(['learning-paths', 'mine', 'user-a'])).toBeUndefined();
      expect(qc.getQueryData(['mini-projects', 'mine', 'user-a'])).toBeUndefined();
      expect(qc.getQueryData(['announcements', 'feed', 'user-a'])).toBeUndefined();
      expect(qc.getQueryData(['catalog-browse', 'supabase', 'user-a', 'categories'])).toBeUndefined();

      expect(qc.getQueryData(['auth', 'sign-in-providers'])).toEqual(['google']);
      expect(qc.getQueryData(['legal', 'published'])).toEqual([{ id: 'terms' }]);
      expect(qc.getQueryData(['catalog-browse', 'public', 'categories'])).toEqual([{ slug: 'ai' }]);
    } finally {
      await services.dispose();
    }
  });

  it('evicts private queries and bumps transport epoch when AccountScopeManager transitions directly before AppServices.transitionAccount', async () => {
    const services = createAppServices();
    const qc = services.queryClient;

    try {
      await services.transitionAccount('user-a');
      const epochBefore = getSupabaseTransportEpoch();

      qc.setQueryData(['account', 'user-a', 'profile'], { id: 'user-a' });
      qc.setQueryData(['studio', 'courses'], [{ id: 'course-1' }]);
      qc.setQueryData(['quiz-history', 'user-a'], [{ attemptId: 'att-1' }]);
      qc.setQueryData(['announcements', 'feed', 'user-a'], [{ id: 'ann-1' }]);
      qc.setQueryData(['catalog-browse', 'public', 'categories'], [{ slug: 'ai' }]);

      // Simulate SupabaseAuthRepository calling accountScope.transitionAccount directly first.
      const directChanged = services.accountScope.transitionAccount(null, qc);
      expect(directChanged).toBe(true);
      await services.transitionAccount(null);

      expect(getSupabaseTransportEpoch()).toBeGreaterThan(epochBefore);
      expect(qc.getQueryData(['account', 'user-a', 'profile'])).toBeUndefined();
      expect(qc.getQueryData(['studio', 'courses'])).toBeUndefined();
      expect(qc.getQueryData(['quiz-history', 'user-a'])).toBeUndefined();
      expect(qc.getQueryData(['announcements', 'feed', 'user-a'])).toBeUndefined();
      expect(qc.getQueryData(['catalog-browse', 'public', 'categories'])).toEqual([{ slug: 'ai' }]);
    } finally {
      await services.dispose();
    }
  });

  it('skips QueryClient retries for non-retryable AppError and allows 1 retry for retryable network errors', async () => {
    const services = createAppServices();
    try {
      const retryOption = services.queryClient.getDefaultOptions().queries?.retry;
      expect(typeof retryOption).toBe('function');

      if (typeof retryOption === 'function') {
        const forbidden = new AppError({
          code: 'FORBIDDEN',
          messageKey: 'error.forbidden',
          safeMessage: 'Yetkisiz.',
          retryable: false,
        });
        const network = new AppError({
          code: 'NETWORK',
          messageKey: 'error.network',
          safeMessage: 'Bağlantı yok.',
          retryable: true,
        });

        expect(retryOption(0, forbidden)).toBe(false);
        expect(retryOption(0, network)).toBe(true);
        expect(retryOption(1, network)).toBe(false);
      }
    } finally {
      await services.dispose();
    }
  });

  it('bumps transport epoch and clears QueryClient on dispose', async () => {
    const services = createAppServices();
    services.queryClient.setQueryData(['auth', 'sign-in-providers'], ['google']);
    const epochBefore = getSupabaseTransportEpoch();

    await services.dispose();

    expect(getSupabaseTransportEpoch()).toBeGreaterThan(epochBefore);
    expect(services.queryClient.getQueryData(['auth', 'sign-in-providers'])).toBeUndefined();
  });
});
