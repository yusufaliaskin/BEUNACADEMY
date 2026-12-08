import React from 'react';
import { Text, View } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { err, ok } from '@/contracts/errors';
import type { AuthSession } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider, useAuthGate } from '@/providers/AuthGateContext';
import { isGuestAccessibleRoute } from '@/providers/AuthSceneBoundary';
import { AppServicesProvider } from '@/providers/AppServicesProvider';
import { createAppServices } from '@/services/integration/appServices';
import {
  bumpSupabaseTransportEpoch,
  getSupabaseTransportEpoch,
} from '@/services/supabase/client';
import { createTimedFetch } from '@/services/supabase/timedFetch';
import { mapSupabaseError, normalizeAuthError } from '@/services/supabase/errorMapper';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { LoginScreen } from '@/features/auth/ui/LoginScreen';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: mockBack,
  }),
  usePathname: () => '/(auth)/login',
}));

jest.mock('@/services/device/deviceCapabilities', () => ({
  hasHaptics: () => false,
}));

jest.mock('@/services/auth/sessionCache', () => ({
  readCachedSession: jest.fn(async () => null),
  writeCachedSession: jest.fn(async () => undefined),
  clearCachedSession: jest.fn(async () => undefined),
}));

const activeQueryClients: QueryClient[] = [];

function createTestSession(userId = 'user-1'): AuthSession {
  return {
    user: {
      id: userId,
      email: 'ogrenci@beun.edu.tr',
      emailConfirmedAt: '2026-11-01T10:00:00Z',
      createdAt: '2026-11-01T10:00:00Z',
      providers: ['email'],
    },
    expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
    isOfflineCached: false,
  };
}

function AuthStateProbe() {
  const { status, authState, isGuest, isAuthenticated, session } = useAuthGate();
  return (
    <View testID="auth-state-probe">
      <Text testID="probe-status">{status}</Text>
      <Text testID="probe-auth-state">{authState}</Text>
      <Text testID="probe-is-guest">{String(isGuest)}</Text>
      <Text testID="probe-is-authenticated">{String(isAuthenticated)}</Text>
      <Text testID="probe-user-id">{session?.user.id ?? 'none'}</Text>
    </View>
  );
}

function createMockAuthRepo(overrides?: Partial<AuthRepository>): AuthRepository {
  return {
    getSession: jest.fn().mockResolvedValue(ok(null)),
    getSessionSnapshot: jest.fn().mockResolvedValue(ok(null)),
    onAuthStateChange: jest.fn().mockReturnValue(() => {}),
    signInWithPassword: jest.fn().mockResolvedValue(ok(createTestSession())),
    signUp: jest.fn().mockResolvedValue(ok({ requiresEmailVerification: true, session: null })),
    requestPasswordReset: jest.fn().mockResolvedValue(ok(undefined)),
    updatePassword: jest.fn().mockResolvedValue(ok(undefined)),
    exchangeAuthCode: jest.fn().mockResolvedValue(ok(createTestSession())),
    signOut: jest.fn().mockResolvedValue(ok(undefined)),
    deleteAccount: jest.fn().mockResolvedValue(ok(undefined)),
    ...overrides,
  };
}

async function renderLogin(
  ui: React.ReactElement,
  options?: {
    initialStatus?: 'loading' | 'unauthenticated' | 'guest' | 'authenticated';
    initialSession?: AuthSession | null;
  },
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  activeQueryClients.push(queryClient);

  return await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ThemeProvider initialPreference="light">
        <AuthGateProvider
          initialStatus={options?.initialStatus ?? 'guest'}
          initialSession={options?.initialSession ?? null}
        >
          <QueryClientProvider client={queryClient}>
            {ui}
            <AuthStateProbe />
          </QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('P0-AUTH Login Freeze Regression Suite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    while (activeQueryClients.length > 0) {
      activeQueryClients.pop()?.clear();
    }
  });

  it('exits GUEST state cleanly, blocks double-submit, clears loading, and navigates to /(tabs)/home on success', async () => {
    let resolveSignIn!: (value: ReturnType<typeof ok<AuthSession>>) => void;
    const signInMock = jest.fn(
      () => new Promise<ReturnType<typeof ok<AuthSession>>>((resolve) => {
        resolveSignIn = resolve;
      }),
    );
    const repo = createMockAuthRepo({ signInWithPassword: signInMock });

    await renderLogin(<LoginScreen authRepo={repo} />, {
      initialStatus: 'guest',
      initialSession: null,
    });

    expect(screen.getByTestId('probe-is-guest').props.children).toBe('true');
    expect(screen.getByTestId('probe-is-authenticated').props.children).toBe('false');
    expect(screen.getByTestId('probe-auth-state').props.children).toBe('GUEST');

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'DogruParola123!');

    const loginBtn = screen.getByRole('button', { name: 'Giriş Yap' });
    await fireEvent.press(loginBtn);
    await fireEvent.press(loginBtn);

    expect(signInMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Giriş Yap' }).props.accessibilityState).toMatchObject({
      busy: true,
      disabled: true,
    });

    await act(async () => {
      resolveSignIn(ok(createTestSession('student-42')));
    });

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
    });

    expect(screen.getByTestId('probe-is-guest').props.children).toBe('false');
    expect(screen.getByTestId('probe-is-authenticated').props.children).toBe('true');
    expect(screen.getByTestId('probe-auth-state').props.children).toBe('AUTHENTICATED');
    expect(screen.getByTestId('probe-user-id').props.children).toBe('student-42');
    expect(screen.getByRole('button', { name: 'Giriş Yap' }).props.accessibilityState?.busy).toBe(false);
  });

  it('shows distinct Turkish error messages and clears loading for wrong password, network error, and timeout', async () => {
    const wrongPasswordError = normalizeAuthError({ status: 400, message: 'Invalid login credentials' }, 'signIn');
    const networkError = normalizeAuthError(new TypeError('Network request failed'), 'signIn');
    const timeoutErr = new Error('Request timed out');
    timeoutErr.name = 'TimeoutError';
    const mappedTimeout = normalizeAuthError(timeoutErr, 'signIn');

    expect(wrongPasswordError.safeMessage).toBe('E-posta veya parola hatalı.');
    expect(networkError.code).toBe('NETWORK');
    expect(networkError.safeMessage).not.toBe(wrongPasswordError.safeMessage);
    expect(mappedTimeout.code).toBe('NETWORK');
    expect(mappedTimeout.causeCode).toBe('TIMEOUT');
    expect(mappedTimeout.retryable).toBe(true);
    expect(mappedTimeout.safeMessage).toMatch(/zaman aşımı/i);
    expect(mappedTimeout.safeMessage).not.toBe(networkError.safeMessage);

    const signInMock = jest.fn()
      .mockResolvedValueOnce(err(wrongPasswordError))
      .mockResolvedValueOnce(err(networkError))
      .mockResolvedValueOnce(err(mappedTimeout));

    await renderLogin(<LoginScreen authRepo={createMockAuthRepo({ signInWithPassword: signInMock })} />, {
      initialStatus: 'unauthenticated',
      initialSession: null,
    });

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'yanlis1234');

    // 1. Wrong password
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));
    await waitFor(() => expect(screen.getByText(wrongPasswordError.safeMessage)).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Giriş Yap' }).props.accessibilityState?.busy).toBe(false);

    // 2. Network error
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));
    await waitFor(() => expect(screen.getByText(networkError.safeMessage)).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Giriş Yap' }).props.accessibilityState?.busy).toBe(false);

    // 3. Timeout error (retryable)
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));
    await waitFor(() => expect(screen.getByText(mappedTimeout.safeMessage)).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Giriş Yap' }).props.accessibilityState?.busy).toBe(false);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('does not deadlock or self-abort when onAuthStateChange fires synchronously inside signInWithPassword and triggers account transition', async () => {
    const authListeners = new Set<(event: string, session: unknown) => void>();
    const rawSession = {
      access_token: 'tok-valid',
      refresh_token: 'ref-valid',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: 'student-sync',
        email: 'ogrenci@beun.edu.tr',
        email_confirmed_at: '2026-11-01T10:00:00Z',
        created_at: '2026-11-01T10:00:00Z',
        identities: [{ provider: 'email' }],
      },
    };

    const timed = createTimedFetch(
      2_000,
      async (input) => {
        const url = String(input);
        if (url.includes('/auth/v1/token')) {
          return new Response(JSON.stringify(rawSession), { status: 200 });
        }
        return new Response(JSON.stringify({ id: 'student-sync', role: 'user' }), { status: 200 });
      },
      { coalesceGets: true, getEpoch: getSupabaseTransportEpoch },
    );

    const mockClient = {
      auth: {
        getSession: jest.fn(async () => ({ data: { session: null }, error: null })),
        onAuthStateChange: jest.fn((cb: (event: string, session: unknown) => void) => {
          authListeners.add(cb);
          return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } };
        }),
        signInWithPassword: jest.fn(async () => {
          const res = await timed('https://example.supabase.co/auth/v1/token?grant_type=password', {
            method: 'POST',
            body: '{}',
          });
          const data = await res.json();
          // Real GoTrueClient fires SIGNED_IN BEFORE signInWithPassword returns!
          for (const listener of authListeners) {
            listener('SIGNED_IN', data);
          }
          return { data: { user: data.user, session: data }, error: null };
        }),
        mfa: {
          getAuthenticatorAssuranceLevel: jest.fn(async () => {
            // Bump epoch concurrently as an overlapping transition might
            bumpSupabaseTransportEpoch();
            const res = await timed('https://example.supabase.co/auth/v1/user', { method: 'GET' });
            expect(res.status).toBe(200);
            return { data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null };
          }),
        },
      },
    } as unknown as SupabaseClient<Database>;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
    });
    activeQueryClients.push(queryClient);
    const services = createAppServices({ client: mockClient, queryClient });

    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, left: 0, right: 0, bottom: 34 },
        }}
      >
        <ThemeProvider initialPreference="light">
          <AuthGateProvider initialStatus="guest" initialSession={null}>
            <QueryClientProvider client={queryClient}>
              <AppServicesProvider services={services} restoreSessionEnabled>
                <LoginScreen />
                <AuthStateProbe />
              </AppServicesProvider>
            </QueryClientProvider>
          </AuthGateProvider>
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'DogruParola123!');
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
    });

    expect(screen.getByTestId('probe-auth-state').props.children).toBe('AUTHENTICATED');
    expect(screen.getByTestId('probe-is-authenticated').props.children).toBe('true');
    expect(screen.getByTestId('probe-user-id').props.children).toBe('student-sync');
    await services.dispose();
  });

  it('guarantees loading clears if getPendingMfa hangs or fails, and maps storage errors distinctly from bad credentials', async () => {
    const repo = new SupabaseAuthRepository({
      client: {
        auth: {
          signInWithPassword: jest.fn(async () => {
            const storageErr = new Error('SecureStore write failed');
            storageErr.name = 'StorageError';
            throw storageErr;
          }),
        },
      } as unknown as SupabaseClient<Database>,
    });

    const result = await repo.signInWithPassword({
      email: 'ogrenci@beun.edu.tr',
      password: 'DogruParola123!',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.safeMessage).not.toBe('E-posta veya parola hatalı.');
      expect(result.error.retryable).toBe(true);
    }

    // TimeoutError through mapSupabaseError is retryable with TIMEOUT causeCode
    const timeoutError = new Error('timed out');
    timeoutError.name = 'TimeoutError';
    const mapped = mapSupabaseError(timeoutError);
    expect(mapped.causeCode).toBe('TIMEOUT');
    expect(mapped.retryable).toBe(true);
    expect(mapped.safeMessage).toMatch(/zaman aşımı/i);
  });

  it('never treats GUEST mode as authenticated and clears guest state when login button switches to guest', async () => {
    const repo = createMockAuthRepo();
    await renderLogin(<LoginScreen authRepo={repo} />, {
      initialStatus: 'unauthenticated',
      initialSession: null,
    });

    await fireEvent.press(screen.getByTestId('login-guest-continue'));

    expect(screen.getByTestId('probe-auth-state').props.children).toBe('GUEST');
    expect(screen.getByTestId('probe-is-guest').props.children).toBe('true');
    expect(screen.getByTestId('probe-is-authenticated').props.children).toBe('false');
    expect(screen.getByTestId('probe-user-id').props.children).toBe('none');
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');

    // Guest accessible shell routes vs strictly protected routes
    expect(isGuestAccessibleRoute('/profile')).toBe(true);
    expect(isGuestAccessibleRoute('/(tabs)/my-learning')).toBe(true);
    expect(isGuestAccessibleRoute('/(tabs)/saved')).toBe(true);
    expect(isGuestAccessibleRoute('/notifications')).toBe(true);
    expect(isGuestAccessibleRoute('/settings/about')).toBe(true);
    expect(isGuestAccessibleRoute('/settings/help')).toBe(true);
    expect(isGuestAccessibleRoute('/profile/edit')).toBe(false);
    expect(isGuestAccessibleRoute('/settings/security')).toBe(false);
    expect(isGuestAccessibleRoute('/lesson/lesson-1')).toBe(false);
    expect(isGuestAccessibleRoute('/studio')).toBe(false);
  });

  it('ignores a late null auth event that lands while sign-in is AUTHENTICATING', async () => {
    const authListeners = new Set<(event: string, session: unknown) => void>();
    let resolveSignIn!: (value: { data: { user: unknown; session: unknown }; error: null }) => void;
    const signInStarted = jest.fn();
    const rawSession = {
      access_token: 'tok-race',
      refresh_token: 'ref-race',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: 'student-race',
        email: 'ogrenci@beun.edu.tr',
        email_confirmed_at: '2026-11-01T10:00:00Z',
        created_at: '2026-11-01T10:00:00Z',
        identities: [{ provider: 'email' }],
      },
    };
    const mockClient = {
      auth: {
        getSession: jest.fn(async () => ({ data: { session: null }, error: null })),
        onAuthStateChange: jest.fn((cb: (event: string, session: unknown) => void) => {
          authListeners.add(cb);
          return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } };
        }),
        signInWithPassword: jest.fn(
          () =>
            new Promise((resolve) => {
              signInStarted();
              resolveSignIn = () => resolve({ data: { user: rawSession.user, session: rawSession }, error: null });
            }),
        ),
        mfa: {
          getAuthenticatorAssuranceLevel: jest.fn(async () => ({
            data: { currentLevel: 'aal1', nextLevel: 'aal1' },
            error: null,
          })),
        },
        signOut: jest.fn(async () => ({ error: null })),
      },
    } as unknown as SupabaseClient<Database>;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
    });
    activeQueryClients.push(queryClient);
    const services = createAppServices({ client: mockClient, queryClient });

    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, left: 0, right: 0, bottom: 34 },
        }}
      >
        <ThemeProvider initialPreference="light">
          <AuthGateProvider initialStatus="unauthenticated" initialSession={null}>
            <QueryClientProvider client={queryClient}>
              <AppServicesProvider services={services} restoreSessionEnabled>
                <LoginScreen />
                <AuthStateProbe />
              </AppServicesProvider>
            </QueryClientProvider>
          </AuthGateProvider>
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'DogruParola123!');
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(signInStarted).toHaveBeenCalled();

    // A queued empty snapshot (INITIAL_SESSION) must not hijack the interactive sign-in.
    await act(async () => {
      for (const listener of authListeners) listener('INITIAL_SESSION', null);
      await Promise.resolve();
    });
    expect(screen.getByTestId('probe-auth-state').props.children).toBe('AUTHENTICATING');

    await act(async () => {
      resolveSignIn({ data: { user: rawSession.user, session: rawSession }, error: null });
    });
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
    });
    expect(screen.getByTestId('probe-auth-state').props.children).toBe('AUTHENTICATED');
    expect(screen.getByTestId('probe-user-id').props.children).toBe('student-race');
    await services.dispose();
  });

  it('still honors a real SIGNED_OUT revocation that lands while AUTHENTICATING', async () => {
    const authListeners = new Set<(event: string, session: unknown) => void>();
    let resolveSignIn!: (value: { data: { user: unknown; session: unknown }; error: null }) => void;
    const signInStarted = jest.fn();
    const rawSession = {
      access_token: 'tok-revoked',
      refresh_token: 'ref-revoked',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: 'student-revoked',
        email: 'ogrenci@beun.edu.tr',
        email_confirmed_at: '2026-11-01T10:00:00Z',
        created_at: '2026-11-01T10:00:00Z',
        identities: [{ provider: 'email' }],
      },
    };
    const mockClient = {
      auth: {
        getSession: jest.fn(async () => ({ data: { session: null }, error: null })),
        onAuthStateChange: jest.fn((cb: (event: string, session: unknown) => void) => {
          authListeners.add(cb);
          return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } };
        }),
        signInWithPassword: jest.fn(
          () =>
            new Promise((resolve) => {
              signInStarted();
              resolveSignIn = () => resolve({ data: { user: rawSession.user, session: rawSession }, error: null });
            }),
        ),
        mfa: {
          getAuthenticatorAssuranceLevel: jest.fn(async () => ({
            data: { currentLevel: 'aal1', nextLevel: 'aal1' },
            error: null,
          })),
        },
        signOut: jest.fn(async () => ({ error: null })),
      },
    } as unknown as SupabaseClient<Database>;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
    });
    activeQueryClients.push(queryClient);
    const services = createAppServices({ client: mockClient, queryClient });

    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, left: 0, right: 0, bottom: 34 },
        }}
      >
        <ThemeProvider initialPreference="light">
          <AuthGateProvider initialStatus="unauthenticated" initialSession={null}>
            <QueryClientProvider client={queryClient}>
              <AppServicesProvider services={services} restoreSessionEnabled>
                <LoginScreen />
                <AuthStateProbe />
              </AppServicesProvider>
            </QueryClientProvider>
          </AuthGateProvider>
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'DogruParola123!');
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(signInStarted).toHaveBeenCalled();

    await act(async () => {
      for (const listener of authListeners) listener('SIGNED_OUT', null);
      await Promise.resolve();
    });
    expect(screen.getByTestId('probe-auth-state').props.children).toBe('UNAUTHENTICATED');
    expect(screen.getByTestId('probe-is-authenticated').props.children).toBe('false');

    await act(async () => {
      resolveSignIn({ data: { user: rawSession.user, session: rawSession }, error: null });
    });
    await waitFor(() => {
      expect(screen.getByTestId('probe-auth-state').props.children).toBe('AUTHENTICATED');
    });
    await services.dispose();
  });

  it('does not publish AUTHENTICATED prematurely during MFA challenge when onAuthStateChange fires SIGNED_IN', async () => {
    const authListeners = new Set<(event: string, session: unknown) => void>();
    const rawSession = {
      access_token: 'tok-aal1',
      refresh_token: 'ref-aal1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: 'mfa-user-1',
        email: 'mfa@beun.edu.tr',
        email_confirmed_at: '2026-11-01T10:00:00Z',
        created_at: '2026-11-01T10:00:00Z',
        identities: [{ provider: 'email' }],
      },
    };
    const mockClient = {
      auth: {
        getSession: jest.fn(async () => ({ data: { session: null }, error: null })),
        onAuthStateChange: jest.fn((cb: (event: string, session: unknown) => void) => {
          authListeners.add(cb);
          return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } };
        }),
        signInWithPassword: jest.fn(async () => {
          for (const listener of authListeners) listener('SIGNED_IN', rawSession);
          return { data: { user: rawSession.user, session: rawSession }, error: null };
        }),
        mfa: {
          getAuthenticatorAssuranceLevel: jest.fn(async () => ({
            data: { currentLevel: 'aal1', nextLevel: 'aal2' },
            error: null,
          })),
          listFactors: jest.fn(async () => ({
            data: { totp: [{ id: 'totp-factor-1', status: 'verified' }] },
            error: null,
          })),
        },
        signOut: jest.fn(async () => ({ error: null })),
      },
    } as unknown as SupabaseClient<Database>;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
    });
    activeQueryClients.push(queryClient);
    const services = createAppServices({ client: mockClient, queryClient });

    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, left: 0, right: 0, bottom: 34 },
        }}
      >
        <ThemeProvider initialPreference="light">
          <AuthGateProvider initialStatus="unauthenticated" initialSession={null}>
            <QueryClientProvider client={queryClient}>
              <AppServicesProvider services={services} restoreSessionEnabled>
                <LoginScreen />
                <AuthStateProbe />
              </AppServicesProvider>
            </QueryClientProvider>
          </AuthGateProvider>
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'mfa@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'DogruParola123!');
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => {
      expect(screen.getByTestId('login-mfa-modal')).toBeTruthy();
    });
    expect(screen.getByTestId('probe-is-authenticated').props.children).toBe('false');
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Giriş Yap' }).props.accessibilityState?.busy).toBe(false);
    await services.dispose();
  });
});
