import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ok } from '@/contracts/errors';
import type { AuthSession } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { ResetPasswordScreen } from '@/features/auth/ui/ResetPasswordScreen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('@/config/env', () => {
  const actual = jest.requireActual('@/config/env');
  return { ...actual, env: { ...actual.env, turnstileSiteKey: 'test-site-key' } };
});

let mockWebViewProps: Record<string, unknown> = {};

jest.mock('react-native-webview', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  const MockWebView = (props: Record<string, unknown>) => {
    mockWebViewProps = props;
    return ReactModule.createElement(View, { testID: 'mock-turnstile-webview' });
  };
  return { WebView: MockWebView };
});

const session: AuthSession = {
  user: { id: 'user-1', email: 'ogrenci@beun.edu.tr', emailConfirmedAt: '2026-11-01T10:00:00Z' },
  expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
  isOfflineCached: false,
};

/** A repository that implements the optional code-based recovery branch. */
function createCodeRecoveryRepo(overrides?: Partial<AuthRepository>): AuthRepository {
  return {
    getSession: jest.fn().mockResolvedValue(ok(null)),
    onAuthStateChange: jest.fn().mockReturnValue(() => {}),
    signInWithPassword: jest.fn().mockResolvedValue(ok(session)),
    signUp: jest.fn().mockResolvedValue(ok({ requiresEmailVerification: true, session: null })),
    requestPasswordReset: jest.fn().mockResolvedValue(ok(undefined)),
    updatePassword: jest.fn().mockResolvedValue(ok(undefined)),
    signOut: jest.fn().mockResolvedValue(ok(undefined)),
    beginPasswordRecovery: jest.fn().mockResolvedValue(ok({ delivery: 'email' })),
    completePasswordRecovery: jest.fn().mockResolvedValue(ok(undefined)),
    ...overrides,
  } as AuthRepository;
}

async function renderScreen(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ThemeProvider initialPreference="light">
        <AuthGateProvider initialStatus="unauthenticated" initialSession={null}>
          <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

async function solveChallenge(token = 'test-captcha-token'): Promise<void> {
  const handler = mockWebViewProps.onMessage as (event: { nativeEvent: { data: string } }) => void;
  await act(async () => {
    handler({ nativeEvent: { data: JSON.stringify({ type: 'token', token }) } });
  });
}

/**
 * The shipped Supabase repository implements no code-based recovery, so the link
 * flow owns the CAPTCHA. The optional code-recovery branch must not become a
 * silent exemption when an implementation appears.
 */
describe('Reset password CAPTCHA gate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWebViewProps = {};
  });

  it('keeps the CAPTCHA visible on the code-recovery branch', async () => {
    const repo = createCodeRecoveryRepo();
    await renderScreen(<ResetPasswordScreen authRepo={repo} />);

    expect(screen.getByTestId('reset-password-turnstile')).toBeTruthy();
  });

  it('blocks the code-recovery request until the challenge is solved', async () => {
    const beginPasswordRecovery = jest.fn().mockResolvedValue(ok({ delivery: 'email' }));
    const repo = createCodeRecoveryRepo({ beginPasswordRecovery });
    await renderScreen(<ResetPasswordScreen authRepo={repo} />);

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.press(screen.getByRole('button', { name: 'Kurtarma Kodu Oluştur' }));

    await waitFor(() => {
      expect(screen.getByText('Güvenlik doğrulamasını tamamlayın.')).toBeTruthy();
    });
    expect(beginPasswordRecovery).not.toHaveBeenCalled();
  });

  it('forwards the challenge token to the code-recovery request', async () => {
    const beginPasswordRecovery = jest.fn().mockResolvedValue(ok({ delivery: 'email' }));
    const repo = createCodeRecoveryRepo({ beginPasswordRecovery });
    await renderScreen(<ResetPasswordScreen authRepo={repo} />);

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await solveChallenge();
    await fireEvent.press(screen.getByRole('button', { name: 'Kurtarma Kodu Oluştur' }));

    await waitFor(() => {
      expect(beginPasswordRecovery).toHaveBeenCalledWith('ogrenci@beun.edu.tr', {
        captchaToken: 'test-captcha-token',
      });
    });
  });

  it('leaves the shipped link-recovery flow unchanged', async () => {
    const requestPasswordReset = jest.fn().mockResolvedValue(ok(undefined));
    const repo = createCodeRecoveryRepo();
    delete (repo as { beginPasswordRecovery?: unknown }).beginPasswordRecovery;
    delete (repo as { completePasswordRecovery?: unknown }).completePasswordRecovery;
    repo.requestPasswordReset = requestPasswordReset;
    await renderScreen(<ResetPasswordScreen authRepo={repo} />);

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.press(screen.getByRole('button', { name: 'Sıfırlama Bağlantısı Gönder' }));
    await waitFor(() => {
      expect(screen.getByText('Güvenlik doğrulamasını tamamlayın.')).toBeTruthy();
    });

    await solveChallenge();
    await fireEvent.press(screen.getByRole('button', { name: 'Sıfırlama Bağlantısı Gönder' }));
    await waitFor(() => {
      expect(requestPasswordReset).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'ogrenci@beun.edu.tr', captchaToken: 'test-captcha-token' }),
      );
    });
  });
});
