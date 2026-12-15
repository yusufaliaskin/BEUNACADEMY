import React from 'react';
import { Pressable, Text } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider, useAuthGate } from '@/providers/AuthGateContext';
import {
  AuthSceneLayout,
  consumePendingProtectedPath,
  isPublicUnauthenticatedRoute,
  rememberPendingProtectedPath,
} from '@/providers/AuthSceneBoundary';

const mockReplace = jest.fn();
const mockPathname = jest.fn(() => '/course/42/lesson/7');
const mockServices = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => mockPathname(),
}));

jest.mock('@/providers/AppServicesProvider', () => ({
  useOptionalAppServices: () => mockServices(),
}));

function AuthControls() {
  const { setSessionState } = useAuthGate();
  return (
    <Pressable
      testID="make-authenticated"
      onPress={() => setSessionState({
        status: 'authenticated',
        session: {
          user: { id: 'uid-1', email: null, emailConfirmedAt: null },
          expiresAtUnixSeconds: 4_000_000_000,
          isOfflineCached: false,
        },
      })}
    >
      <Text>sign in</Text>
    </Pressable>
  );
}

function RestoreProbe() {
  const { restoreError, retrySessionRestore, status } = useAuthGate();
  return (
    <>
      <Text testID="restore-status">{status}</Text>
      <Text testID="restore-error">{restoreError ?? ''}</Text>
      <Pressable testID="restore-retry" onPress={retrySessionRestore}><Text>retry</Text></Pressable>
    </>
  );
}

async function renderBoundary(
  status: 'loading' | 'unauthenticated' | 'authenticated',
  routeName: string,
) {
  return await render(
    <ThemeProvider>
      <AuthGateProvider initialStatus={status}>
        <AuthSceneLayout route={{ name: routeName }}>
          <Text testID="private-child">private route mounted</Text>
        </AuthSceneLayout>
        <AuthControls />
      </AuthGateProvider>
    </ThemeProvider>,
  );
}

describe('root auth scene boundary', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockServices.mockReset();
    mockPathname.mockReturnValue('/course/42/lesson/7');
    consumePendingProtectedPath();
  });

  it('requires a session everywhere except consent legal documents', () => {
    expect(isPublicUnauthenticatedRoute('/(tabs)/home')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/(tabs)/explore')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/(tabs)/search')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/course/python-basics')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/category/yazilim')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/course/python-basics/lesson/7')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/lesson/lesson-1')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/quiz/quiz-1')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/legal')).toBe(true);
    expect(isPublicUnauthenticatedRoute('/legal/privacy-policy')).toBe(true);
  });

  it('only retains safe internal return paths', () => {
    rememberPendingProtectedPath('/course/python-basics');
    expect(consumePendingProtectedPath()).toBe('/course/python-basics');
    rememberPendingProtectedPath('//evil.example');
    expect(consumePendingProtectedPath()).toBeNull();
  });

  it.each([
    ['suspended', 'Hesabınız askıya alındı'],
    ['disabled', 'Hesabınız devre dışı'],
  ])('blocks a restored %s account before mounting a protected route', async (accountStatus, heading) => {
    const signOut = jest.fn().mockResolvedValue({ ok: true });
    mockServices.mockReturnValue({
      profile: { getProfile: jest.fn().mockResolvedValue({ ok: true, data: { id: 'uid-1', accountStatus } }) },
      auth: { signOut },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
    });
    const view = await render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthGateProvider initialSession={{
            user: { id: 'uid-1', email: null, emailConfirmedAt: null },
            expiresAtUnixSeconds: 4_000_000_000,
            isOfflineCached: false,
          }}>
            <AuthSceneLayout route={{ name: 'course/[id]' }}>
              <Text testID="private-child">private route mounted</Text>
            </AuthSceneLayout>
          </AuthGateProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(view.getByText(heading)).toBeTruthy());
    expect(view.queryByTestId('private-child')).toBeNull();
    await fireEvent.press(view.getByText('Çıkış yap'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(auth)/login'));
    expect(signOut).toHaveBeenCalledTimes(1);
    await view.unmount();
    queryClient.clear();
  });

  it.each(['(tabs)', 'studio', 'course/[id]', 'unknown-route'])(
    'does not mount protected route children for %s while restore is unresolved',
    async (routeName) => {
      await renderBoundary('loading', routeName);
      expect(screen.queryByTestId('private-child')).toBeNull();
      expect(screen.getByTestId('protected-scene-boundary')).toBeTruthy();
    },
  );

  it('keeps auth routes reachable during restore and reveals a protected deep link only after ready session publish', async () => {
    const view = await render(
      <ThemeProvider>
        <AuthGateProvider initialStatus="loading">
          <AuthSceneLayout route={{ name: '(auth)' }}>
            <Text testID="auth-child">auth route mounted</Text>
          </AuthSceneLayout>
          <AuthSceneLayout route={{ name: 'studio' }}>
            <Text testID="private-child">private route mounted</Text>
          </AuthSceneLayout>
          <AuthControls />
        </AuthGateProvider>
      </ThemeProvider>,
    );
    expect(view.getByTestId('auth-child')).toBeTruthy();
    expect(view.queryByTestId('private-child')).toBeNull();
    await fireEvent.press(view.getByTestId('make-authenticated'));
    await waitFor(() => expect(view.getByTestId('private-child')).toBeTruthy());
    await view.unmount();
  });

  it('offers retry and retains an internal pending deep link for the normal login entry', async () => {
    const view = await render(
      <ThemeProvider>
        <AuthGateProvider initialStatus="unauthenticated">
          <AuthSceneLayout route={{ name: 'course/[id]' }}>
            <Text testID="private-child">private route mounted</Text>
          </AuthSceneLayout>
        </AuthGateProvider>
      </ThemeProvider>,
    );
    await fireEvent.press(view.getByText('Giriş ekranına git'));
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
    expect(consumePendingProtectedPath()).toBe('/course/42/lesson/7');
    expect(view.queryByTestId('private-child')).toBeNull();
    await view.unmount();
  });

  it('shows a real restore error and retries through the compatible injected resolver', async () => {
    const resolver = jest.fn()
      .mockRejectedValueOnce(new Error('storage unavailable'))
      .mockResolvedValueOnce({
        user: { id: 'restored-user', email: null, emailConfirmedAt: null },
        expiresAtUnixSeconds: 4_000_000_000,
        isOfflineCached: false,
      });
    const view = await render(
      <ThemeProvider>
        <AuthGateProvider resolveSession={resolver}>
          <AuthSceneLayout route={{ name: 'studio' }}>
            <Text testID="private-child">private route mounted</Text>
          </AuthSceneLayout>
          <RestoreProbe />
        </AuthGateProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(view.getByTestId('restore-error').props.children).toContain('Oturum doğrulanamadı'));
    expect(view.queryByTestId('private-child')).toBeNull();
    await fireEvent.press(view.getByTestId('restore-retry'));
    await waitFor(() => expect(resolver).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view.getByTestId('restore-status').props.children).toBe('authenticated'));
    await waitFor(() => expect(view.getByTestId('private-child')).toBeTruthy());
    expect(view.getByTestId('restore-error').props.children).toBe('');
    await view.unmount();
  });
});
