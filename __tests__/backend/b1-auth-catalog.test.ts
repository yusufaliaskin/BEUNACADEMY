import { QueryClient } from '@tanstack/react-query';
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { AppError } from '@/contracts/errors';
import { redirectSystemPath } from '@/app/+native-intent';
import {
  createChunkedSecureStoreAdapter,
  getSupabaseClient,
} from '@/services/supabase/client';
import { mapSupabaseError, normalizeAuthError } from '@/services/supabase/errorMapper';
import {
  ALLOWED_AUTH_CALLBACK_URL,
  PkceReplayTracker,
  validateAuthRedirectUrl,
  validatePkceCallback,
} from '@/services/auth/pkce';
import { AccountScopeManager, accountQueryKeys } from '@/services/auth/accountScope';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import {
  createLatestRequestGuard,
  matchesTurkishSearch,
  normalizeTurkishSearch,
} from '@/features/discovery/domain/searchUtils';

jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));

/* -------------------------------------------------------------------------- */
/* Helpers & In-Memory Fakes                                                  */
/* -------------------------------------------------------------------------- */

function createMemorySecureStore() {
  const store = new Map<string, string>();
  return {
    store,
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
  };
}

describe('B1 — Auth, PKCE, SecureStore, Account Isolation, Catalog & Enrollment', () => {
  /* ------------------------------------------------------------------------ */
  /* 1. SecureStore Chunked Adapter                                           */
  /* ------------------------------------------------------------------------ */
  describe('SecureStore chunked adapter', () => {
    it('round-trips a >2048 byte JWT session without logging secrets', async () => {
      const memoryStore = createMemorySecureStore();
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const adapter = createChunkedSecureStoreAdapter(memoryStore);
      const largeJwt = JSON.stringify({
        access_token: 'eyJ' + 'a'.repeat(2500) + '.sig',
        refresh_token: 'rt_' + 'b'.repeat(1600),
      });

      await adapter.setItem('sb-auth-token', largeJwt);

      // Every stored chunk must be <= 2048 bytes
      for (const [, val] of memoryStore.store.entries()) {
        expect(Buffer.byteLength(val, 'utf8')).toBeLessThanOrEqual(2048);
      }

      const restored = await adapter.getItem('sb-auth-token');
      expect(restored).toBe(largeJwt);

      await adapter.removeItem('sb-auth-token');
      expect(await adapter.getItem('sb-auth-token')).toBeNull();
      expect(memoryStore.store.size).toBe(0);

      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();

      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    });

    it('returns clean configuration error when Supabase env is missing', () => {
      const res = getSupabaseClient({ url: undefined, anonKey: undefined });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(AppError);
        expect(res.error.code).toBe('NETWORK');
      }
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 2. PKCE Callback & Redirect Allowlist                                    */
  /* ------------------------------------------------------------------------ */
  describe('PKCE & redirect allowlist', () => {
    it('routes the registered native callback to the public Expo route on cold and warm launches', () => {
      for (const initial of [true, false]) {
        expect(redirectSystemPath({ path: 'beunacademy://auth/callback?code=valid_code', initial }))
          .toBe('/callback?code=valid_code');
        expect(redirectSystemPath({ path: 'beunacademy://course/python', initial }))
          .toBe('beunacademy://course/python');
      }
    });

    it('accepts valid beunacademy://auth/callback and rejects backslash bypasses', () => {
      const valid = validateAuthRedirectUrl('beunacademy://auth/callback');
      expect(valid.ok).toBe(true);

      const bypass1 = validateAuthRedirectUrl('beunacademy://auth/callback/\\evil.com');
      expect(bypass1.ok).toBe(false);

      const bypass2 = validateAuthRedirectUrl('https://evil.com/\\beunacademy://auth/callback');
      expect(bypass2.ok).toBe(false);

      const bypass3 = validateAuthRedirectUrl('beunacademy://user@evil.com/auth/callback');
      expect(bypass3.ok).toBe(false);
    });

    it('accepts a web callback only for the exact allowlisted browser origin', () => {
      const origin = 'http://localhost:18081';
      expect(validateAuthRedirectUrl(`${origin}/callback`, [origin]).ok).toBe(true);
      // Same path on another origin stays rejected.
      expect(validateAuthRedirectUrl('https://attacker.test/callback', [origin]).ok).toBe(false);
      // Without an allowlist, every web callback is rejected.
      expect(validateAuthRedirectUrl(`${origin}/callback`).ok).toBe(false);
      // Non-callback paths on the allowlisted origin are still rejected.
      expect(validateAuthRedirectUrl(`${origin}/admin`, [origin]).ok).toBe(false);
      // Userinfo spoofing remains blocked even on an allowlisted origin.
      expect(validateAuthRedirectUrl(`http://evil@localhost:18081/callback`, [origin]).ok).toBe(false);

      const tracker = new PkceReplayTracker();
      const web = validatePkceCallback(`${origin}/callback?code=web_code_1`, tracker, undefined, [origin]);
      expect(web.ok).toBe(true);
      const webReplay = validatePkceCallback(`${origin}/callback?code=web_code_1`, tracker, undefined, [origin]);
      expect(webReplay.ok).toBe(false);
    });

    it('rejects expired, replayed, and malformed PKCE callback tokens', () => {
      const tracker = new PkceReplayTracker();
      const now = Math.floor(Date.now() / 1000);

      const malformed = validatePkceCallback('beunacademy://auth/callback', tracker, now);
      expect(malformed.ok).toBe(false);
      if (!malformed.ok) expect(malformed.error.code).toBe('VALIDATION');

      const expired = validatePkceCallback(
        `beunacademy://auth/callback?code=valid_code_1&expires_at=${now - 10}`,
        tracker,
        now,
      );
      expect(expired.ok).toBe(false);
      if (!expired.ok) expect(expired.error.code).toBe('AUTH_REQUIRED');

      const first = validatePkceCallback(
        `beunacademy://auth/callback?code=valid_code_2&expires_at=${now + 300}`,
        tracker,
        now,
      );
      expect(first.ok).toBe(true);

      const replay = validatePkceCallback(
        `beunacademy://auth/callback?code=valid_code_2&expires_at=${now + 300}`,
        tracker,
        now,
      );
      expect(replay.ok).toBe(false);
      if (!replay.ok) expect(replay.error.code).toBe('AUTH_REQUIRED');
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 3. Error Mapper & Auth Policy Gate                                       */
  /* ------------------------------------------------------------------------ */
  describe('Error mapper & Auth policy gate', () => {
    it('exchanges a recovery token hash with GoTrue and preserves the authenticated purpose', async () => {
      const verifyOtp = jest.fn().mockResolvedValue({
        data: { session: { user: { id: 'recovery-user' } } }, error: null,
      });
      const exchangeCodeForSession = jest.fn();
      const repo = new SupabaseAuthRepository({
        client: { auth: { verifyOtp, exchangeCodeForSession } } as unknown as SupabaseClient<Database>,
        accountScope: new AccountScopeManager(),
      });
      const token = 'fake_recovery_hash';
      const invalid = await repo.exchangeAuthCode(`beunacademy://auth/callback?token_hash=${token}&type=recovery&code=both`);
      expect(invalid.ok).toBe(false);
      expect(verifyOtp).not.toHaveBeenCalled();
      const result = await repo.exchangeAuthCode(`beunacademy://auth/callback?token_hash=${token}&type=recovery`);
      expect(verifyOtp).toHaveBeenCalledWith({ token_hash: token, type: 'recovery' });
      expect(exchangeCodeForSession).not.toHaveBeenCalled();
      expect(result).toMatchObject({ ok: true, data: { purpose: 'password-recovery', user: { id: 'recovery-user' } } });
    });

    it('accepts an instructor invitation only after setting the invited account password', async () => {
      const session = { user: { id: 'invited-user', user_metadata: { instructor_invitation_id: 'fixture' } } };
      const verifyOtp = jest.fn().mockResolvedValue({ data: { session }, error: null });
      const getSession = jest.fn().mockResolvedValue({ data: { session }, error: null });
      const updateUser = jest.fn().mockResolvedValue({ error: null });
      const rpc = jest.fn().mockResolvedValue({ data: true, error: null });
      const repo = new SupabaseAuthRepository({
        client: { auth: { verifyOtp, getSession, updateUser }, rpc } as unknown as SupabaseClient<Database>,
        accountScope: new AccountScopeManager(),
      });

      expect(await repo.exchangeAuthCode('beunacademy://auth/callback?token_hash=fixture_hash&type=invite'))
        .toMatchObject({ ok: true, data: { purpose: 'instructor-invite' } });
      expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'fixture_hash', type: 'invite' });
      expect(rpc).not.toHaveBeenCalled();
      expect(await repo.updatePassword('password-test', { acceptInstructorInvite: true })).toMatchObject({ ok: true });
      expect(rpc).toHaveBeenCalledWith('accept_instructor_invitation');
      expect(updateUser.mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]!);
    });

    it('uses the registered native callback for signup and resend', async () => {
      const signUp = jest.fn().mockResolvedValue({ data: { session: null }, error: null });
      const resend = jest.fn().mockResolvedValue({ error: null });
      const repo = new SupabaseAuthRepository({
        client: { auth: { signUp, resend } } as unknown as SupabaseClient<Database>,
        accessPolicyMode: 'open_registration',
      });
      const email = 'student@example.com';
      expect(await repo.signUp({ email, password: 'password123', firstName: 'Test', lastName: 'User', acceptTerms: true }))
        .toEqual({ ok: true, data: { session: null, requiresEmailVerification: true } });
      await repo.resendVerificationEmail(email);
      expect(signUp).toHaveBeenCalledWith({
        email, password: 'password123', options: {
          emailRedirectTo: ALLOWED_AUTH_CALLBACK_URL,
          data: { display_name: 'Test User', first_name: 'Test', last_name: 'User' },
        },
      });
      expect(resend).toHaveBeenCalledWith({
        type: 'signup', email, options: { emailRedirectTo: ALLOWED_AUTH_CALLBACK_URL },
      });
    });

    it('normalizes login errors to prevent account enumeration', () => {
      const err1 = normalizeAuthError({ message: 'User not found' }, 'signIn');
      const err2 = normalizeAuthError({ message: 'Invalid login credentials' }, 'signIn');
      expect(err1.code).toBe('AUTH_REQUIRED');
      expect(err2.code).toBe('AUTH_REQUIRED');
      expect(err1.safeMessage).toBe(err2.safeMessage);
    });

    it('maps Postgres SQLSTATE codes to canonical AppErrorCode', () => {
      expect(mapSupabaseError({ code: '42501', message: 'rls' }).code).toBe('FORBIDDEN');
      expect(mapSupabaseError({ code: '23505', message: 'dup' }).code).toBe('CONFLICT');
      expect(mapSupabaseError({ status: 429, message: 'too many' }).code).toBe('RATE_LIMIT');
    });

    it('blocks public signUp under invite_or_allowlist policy', async () => {
      const mockClient = {
        auth: {
          signUp: jest.fn(),
          getSession: jest.fn(),
          onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
        },
      } as unknown as SupabaseClient<Database>;

      const repo = new SupabaseAuthRepository({
        client: mockClient,
        accountScope: new AccountScopeManager(),
        accessPolicyMode: 'invite_or_allowlist',
      });

      const res = await repo.signUp({
        email: 'student@example.com',
        password: 'StrongPassword123!',
        firstName: 'Test',
        lastName: 'User',
        acceptTerms: true,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('FORBIDDEN');
      expect(mockClient.auth.signUp).not.toHaveBeenCalled();
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 4. Cross-Account Isolation                                               */
  /* ------------------------------------------------------------------------ */
  describe('Cross-account isolation', () => {
    it('aborts in-flight requests and clears private cache on Account A -> Account B switch', async () => {
      const queryClient = new QueryClient({
        defaultOptions: {
          queries: { retry: false, gcTime: 0 },
          mutations: { retry: false, gcTime: 0 },
        },
      });
      const scope = new AccountScopeManager();

      scope.transitionAccount('user-a', queryClient);
      const signalA = scope.getAbortSignal();
      const epochA = scope.getEpoch();
      expect(signalA.aborted).toBe(false);

      queryClient.setQueryData(accountQueryKeys('user-a').courseDetail('course-1'), {
        secret: 'user-a-enrollment',
      });
      expect(
        queryClient.getQueryData(accountQueryKeys('user-a').courseDetail('course-1')),
      ).toBeDefined();

      // Switch to user-b
      scope.transitionAccount('user-b', queryClient);

      expect(signalA.aborted).toBe(true);
      expect(scope.getEpoch()).toBeGreaterThan(epochA);
      expect(
        queryClient.getQueryData(accountQueryKeys('user-a').courseDetail('course-1')),
      ).toBeUndefined();

      queryClient.clear();
    });

    it('keeps public catalog queries alive across an account switch', async () => {
      const queryClient = new QueryClient({
        defaultOptions: {
          queries: { retry: false, gcTime: 0 },
          mutations: { retry: false, gcTime: 0 },
        },
      });
      const scope = new AccountScopeManager();
      scope.transitionAccount('user-a', queryClient);
      queryClient.setQueryData(['catalog-browse', 'public', 'course', 'siber-guvenlik'], { title: 'Public course' });
      queryClient.setQueryData(accountQueryKeys('user-a').courseDetail('course-1'), { secret: true });

      scope.transitionAccount('user-b', queryClient);

      expect(queryClient.getQueryData(['catalog-browse', 'public', 'course', 'siber-guvenlik'])).toEqual({ title: 'Public course' });
      expect(queryClient.getQueryData(accountQueryKeys('user-a').courseDetail('course-1'))).toBeUndefined();
      queryClient.clear();
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 5. Turkish Search, Catalog Filtering, Pagination, Nullable Metadata      */
  /* ------------------------------------------------------------------------ */
  describe('Turkish search & CatalogRepository', () => {
    it('normalizes Turkish İ/I characters accurately', () => {
      expect(normalizeTurkishSearch('İleri Tipografi')).toBe('ileri tipografi');
      expect(normalizeTurkishSearch('ISINMA')).toBe('ısınma');
      expect(matchesTurkishSearch('İleri Programlama', 'ileri')).toBe(true);
      expect(matchesTurkishSearch('ISINMA HAREKETLERİ', 'ısınma')).toBe(true);
    });

    it('cancels stale search requests via latest-request-wins guard', () => {
      const guard = createLatestRequestGuard();
      const req1 = guard.next();
      const req2 = guard.next();

      expect(req1.signal.aborted).toBe(true);
      expect(guard.isLatest(req1.id)).toBe(false);
      expect(req2.signal.aborted).toBe(false);
      expect(guard.isLatest(req2.id)).toBe(true);
    });

    it('filters published courses by category id/slug, Turkish query + skills, sort allowlist, cursor pagination, and preserves null metadata', async () => {
      const categoriesRows = [
        {
          id: 'cat-1',
          slug: 'yazilim',
          name: 'Yazılım',
          description: null,
          accent: null,
          artwork_key: null,
          position: 1,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ];

      const coursesRows = [
        {
          id: 'c-1',
          slug: 'ileri-react',
          category_id: 'cat-1',
          title: 'İleri React Native',
          subtitle: null,
          description: null,
          cover_key: null,
          difficulty: 'intermediate' as const,
          language: 'tr',
          estimated_minutes: null,
          outcomes_json: [],
          prerequisites_json: [],
          skills_json: ['TypeScript', 'İleri Mobil'],
          target_audience: null,
          instructor_name: null,
          instructor_title: null,
          published: true,
          content_version: 1,
          search_vector: null,
          created_at: '2026-02-01T00:00:00Z',
          updated_at: '2026-02-01T00:00:00Z',
        },
        {
          id: 'c-2',
          slug: 'gizli-kurs',
          category_id: 'cat-1',
          title: 'Taslak Kurs',
          subtitle: null,
          description: null,
          cover_key: null,
          difficulty: 'beginner' as const,
          language: 'tr',
          estimated_minutes: null,
          outcomes_json: [],
          prerequisites_json: [],
          skills_json: [],
          target_audience: null,
          instructor_name: null,
          instructor_title: null,
          published: false,
          content_version: 1,
          search_vector: null,
          created_at: '2026-02-02T00:00:00Z',
          updated_at: '2026-02-02T00:00:00Z',
        },
      ];

      const mockClient = {
        from: jest.fn((table: string) => {
          if (table === 'categories') {
            return {
              select: () => ({
                order: async () => ({ data: categoriesRows, error: null }),
              }),
            };
          }
          if (table === 'courses') {
            return {
              select: () => ({
                eq: (_col: string, val: unknown) => ({
                  order: async () => ({
                    data: coursesRows.filter((c) => c.published === val),
                    error: null,
                  }),
                  maybeSingle: async () => ({
                    data:
                      coursesRows.find(
                        (c) => c.published && (c.id === val || c.slug === val),
                      ) ?? null,
                    error: null,
                  }),
                }),
                order: async () => ({
                  data: coursesRows.filter((c) => c.published),
                  error: null,
                }),
              }),
            };
          }
          if (table === 'course_stats') {
            return {
              select: () => ({
                in: async () => ({ data: [], error: null }),
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            }),
          };
        }),
      } as unknown as SupabaseClient<Database>;

      const repo = new SupabaseCatalogRepository({
        client: mockClient,
        accountScope: new AccountScopeManager(),
      });

      // Invalid sort must be rejected
      const badSort = await repo.listCourses({
        sort: 'popularity_hack' as unknown as 'newest',
      });
      expect(badSort.ok).toBe(false);
      if (!badSort.ok) expect(badSort.error.code).toBe('VALIDATION');

      // Filter by category slug + Turkish search
      const listed = await repo.listCourses({
        category: 'yazilim',
        query: 'ileri',
        limit: 10,
      });
      expect(listed.ok).toBe(true);
      if (listed.ok) {
        expect(listed.data.items).toHaveLength(1);
        const item = listed.data.items[0]!;
        expect(item.id).toBe('c-1');
        expect(item.subtitle).toBeNull();
        expect(item.estimatedMinutes).toBeNull();
      }

      // Unpublished course access denied
      const unpub = await repo.getCourse('gizli-kurs');
      expect(unpub.ok).toBe(false);
      if (!unpub.ok) expect(unpub.error.code).toBe('NOT_FOUND');
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 6. Idempotent Enrollment                                                 */
  /* ------------------------------------------------------------------------ */
  describe('Idempotent enrollment', () => {
    it('coalesces concurrent and sequential retries with same operationId via enroll_course_self and rejects conflicting courseId', async () => {
      const rpcResult = { data: { courseId: 'c-1', enrolled: true }, error: null } as {
        data: unknown; error: unknown; abortSignal?: () => typeof rpcResult;
      };
      rpcResult.abortSignal = () => rpcResult;
      const rpcMock = jest.fn((_fn: string, _args: Record<string, unknown>) => rpcResult);
      const single = jest.fn(async () => ({
        data: {
          id: 'enr-1',
          profile_id: 'user-a',
          course_id: 'c-1',
          enrolled_at: '2026-02-01T10:00:00Z',
          completed_at: null,
        },
        error: null,
      }));
      const selectChain = {
        eq: () => selectChain,
        abortSignal: () => selectChain,
        single,
      };
      const mockClient = {
        auth: {
          getSession: jest.fn(async () => ({
            data: {
              session: {
                user: { id: 'user-a', email: 'a@beun.edu.tr', email_confirmed_at: null },
                expires_at: Math.floor(Date.now() / 1000) + 3600,
              },
            },
            error: null,
          })),
        },
        rpc: rpcMock,
        from: jest.fn(() => ({ select: () => selectChain })),
      } as unknown as SupabaseClient<Database>;

      const scope = new AccountScopeManager();
      scope.transitionAccount('user-a');
      const repo = new SupabaseCatalogRepository({
        client: mockClient,
        accountScope: scope,
      });

      const [r1, r2] = await Promise.all([
        repo.enroll({ courseId: 'c-1', operationId: 'op-uuid-1' }),
        repo.enroll({ courseId: 'c-1', operationId: 'op-uuid-1' }),
      ]);
      const r3 = await repo.enroll({ courseId: 'c-1', operationId: 'op-uuid-1' });

      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      expect(r3.ok).toBe(true);
      expect(rpcMock).toHaveBeenCalledTimes(1);
      expect(rpcMock).toHaveBeenCalledWith('enroll_course_self', { p_course: 'c-1' });
      if (r1.ok && r2.ok && r3.ok) {
        expect(r1.data.id).toBe(r2.data.id);
        expect(r3.data.id).toBe(r1.data.id);
      }

      const conflictInMem = await repo.enroll({ courseId: 'c-2', operationId: 'op-uuid-1' });
      expect(conflictInMem.ok).toBe(false);
      if (!conflictInMem.ok) {
        expect(conflictInMem.error.code).toBe('CONFLICT');
      }
    });
  });

  describe('Native OAuth', () => {
    it('exchanges a Google PKCE callback captured from the system browser', async () => {
      const platform = jest.replaceProperty(Platform, 'OS', 'android');
      try {
        const signInWithOAuth = jest.fn().mockResolvedValue({ data: { url: 'https://provider.example/authorize' }, error: null });
        const exchangeCodeForSession = jest.fn().mockResolvedValue({
          data: { session: { user: { id: 'u-social', email: 's@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' }, expires_at: Math.floor(Date.now() / 1000) + 3600 } },
          error: null,
        });
        (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({ type: 'success', url: `${ALLOWED_AUTH_CALLBACK_URL}?code=social_code_1` });
        const repo = new SupabaseAuthRepository({
          client: { auth: { signInWithOAuth, exchangeCodeForSession } } as unknown as SupabaseClient<Database>,
          accountScope: new AccountScopeManager(),
        });
        const result = await repo.signInWithProvider('google');
        expect(signInWithOAuth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: ALLOWED_AUTH_CALLBACK_URL, skipBrowserRedirect: true } });
        expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith('https://provider.example/authorize', ALLOWED_AUTH_CALLBACK_URL);
        expect(result).toMatchObject({ ok: true, data: { user: { id: 'u-social' } } });
      } finally {
        platform.restore();
      }
    });

    it('maps a dismissed browser session to a retryable cancellation', async () => {
      const platform = jest.replaceProperty(Platform, 'OS', 'android');
      try {
        const signInWithOAuth = jest.fn().mockResolvedValue({ data: { url: 'https://provider.example/authorize' }, error: null });
        const exchangeCodeForSession = jest.fn();
        (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({ type: 'cancel' });
        const repo = new SupabaseAuthRepository({
          client: { auth: { signInWithOAuth, exchangeCodeForSession } } as unknown as SupabaseClient<Database>,
          accountScope: new AccountScopeManager(),
        });
        const result = await repo.signInWithProvider('google');
        expect(exchangeCodeForSession).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.safeMessage).toMatch(/iptal/i);
          expect(result.error.retryable).toBe(true);
        }
      } finally {
        platform.restore();
      }
    });
  });

  describe('MFA sign-in challenge', () => {
    function mfaClient(overrides: Record<string, jest.Mock> = {}) {
      return {
        auth: {
          mfa: {
            getAuthenticatorAssuranceLevel: overrides.getLevel ?? jest.fn().mockResolvedValue({ data: { currentLevel: 'aal1', nextLevel: 'aal2' }, error: null }),
            listFactors: overrides.listFactors ?? jest.fn().mockResolvedValue({ data: { totp: [{ id: 'factor-1', status: 'verified' }] }, error: null }),
            challenge: overrides.challenge ?? jest.fn().mockResolvedValue({ data: { id: 'challenge-1' }, error: null }),
            verify: overrides.verify ?? jest.fn().mockResolvedValue({ data: {}, error: null }),
          },
          getSession: overrides.getSession ?? jest.fn().mockResolvedValue({
            data: { session: { user: { id: 'mfa-user' }, expires_at: Math.floor(Date.now() / 1000) + 3600 } },
            error: null,
          }),
        },
      } as never;
    }

    it('detects and completes the aal2 TOTP challenge', async () => {
      const client = mfaClient();
      const repo = new SupabaseAuthRepository({ client, accountScope: new AccountScopeManager() });
      const pending = await repo.getPendingMfa();
      expect(pending).toMatchObject({ ok: true, data: { factorId: 'factor-1' } });
      const result = await repo.verifyMfaCode('123456');
      expect(result.ok).toBe(true);
      expect((client as unknown as { auth: { mfa: { verify: jest.Mock } } }).auth.mfa.verify)
        .toHaveBeenCalledWith({ factorId: 'factor-1', challengeId: 'challenge-1', code: '123456' });
    });

    it('returns no pending factor for aal1-only sessions and rejects malformed codes', async () => {
      const repo = new SupabaseAuthRepository({
        client: mfaClient({ getLevel: jest.fn().mockResolvedValue({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null }) }),
        accountScope: new AccountScopeManager(),
      });
      expect(await repo.getPendingMfa()).toMatchObject({ ok: true, data: null });
      const result = await repo.verifyMfaCode('12ab');
      expect(result.ok).toBe(false);
    });
  });
});
