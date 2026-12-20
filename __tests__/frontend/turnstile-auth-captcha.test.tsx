import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok } from '@/contracts/errors';
import type { AuthSession } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { LoginScreen } from '@/features/auth/ui/LoginScreen';
import { RegisterScreen } from '@/features/auth/ui/RegisterScreen';
import { ResetPasswordScreen } from '@/features/auth/ui/ResetPasswordScreen';
import { VerifyEmailScreen } from '@/features/auth/ui/VerifyEmailScreen';

jest.mock('@/features/legal/data/legalRepository', () => ({
  ...jest.requireActual('@/features/legal/data/legalRepository'),
  listPublishedLegalDocuments: jest.fn().mockResolvedValue([
    { id: 'terms-1', documentType: 'terms', title: 'Kullanım Koşulları', version: 1, locale: 'tr-TR', content: 'Koşullar' },
  ]),
}));

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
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

function createRepo(overrides?: Partial<AuthRepository>): AuthRepository {
  return {
    getSession: jest.fn().mockResolvedValue(ok(null)),
    onAuthStateChange: jest.fn().mockReturnValue(() => {}),
    signInWithPassword: jest.fn().mockResolvedValue(ok(session)),
    signUp: jest.fn().mockResolvedValue(ok({ requiresEmailVerification: true, session: null })),
    requestPasswordReset: jest.fn().mockResolvedValue(ok(undefined)),
    updatePassword: jest.fn().mockResolvedValue(ok(undefined)),
    signOut: jest.fn().mockResolvedValue(ok(undefined)),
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

describe('Auth screens with an enabled CAPTCHA', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWebViewProps = {};
  });

  test('login renders the widget and blocks the submit until the challenge is solved', async () => {
    const signIn = jest.fn().mockResolvedValue(ok(session));
    const repo = createRepo({ signInWithPassword: signIn });
    await renderScreen(<LoginScreen authRepo={repo} />);

    expect(screen.getByTestId('login-turnstile')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'gizli1234');
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => {
      expect(screen.getByText('Güvenlik doğrulamasını tamamlayın.')).toBeTruthy();
    });
    expect(signIn).not.toHaveBeenCalled();
  });

  test('login forwards the challenge token to the repository', async () => {
    const signIn = jest.fn().mockResolvedValue(ok(session));
    const repo = createRepo({ signInWithPassword: signIn });
    await renderScreen(<LoginScreen authRepo={repo} />);

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'gizli1234');
    await solveChallenge();
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => {
      expect(signIn).toHaveBeenCalledWith({
        email: 'ogrenci@beun.edu.tr',
        password: 'gizli1234',
        captchaToken: 'test-captcha-token',
      });
    });
  });

  test('login requires a fresh challenge after a failed attempt', async () => {
    const signIn = jest.fn().mockResolvedValue(
      err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'auth.invalidCredentials',
          safeMessage: 'E-posta veya parola hatalı.',
        }),
      ),
    );
    const repo = createRepo({ signInWithPassword: signIn });
    await renderScreen(<LoginScreen authRepo={repo} />);

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'gizli1234');
    await solveChallenge();
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => {
      expect(screen.getByText('E-posta veya parola hatalı.')).toBeTruthy();
    });
    expect(signIn).toHaveBeenCalledTimes(1);

    // The consumed token is dropped, so a second attempt needs a new challenge.
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));
    await waitFor(() => {
      expect(screen.getByText('Güvenlik doğrulamasını tamamlayın.')).toBeTruthy();
    });
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  test('register blocks and forwards the challenge token', async () => {
    const signUp = jest.fn().mockResolvedValue(ok({ requiresEmailVerification: true, session: null }));
    const repo = createRepo({ signUp });
    await renderScreen(<RegisterScreen authRepo={repo} accessPolicyMode="open" />);

    expect(screen.getByTestId('register-turnstile')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Ad'), 'Ayşe');
    await fireEvent.changeText(screen.getByLabelText('Soyad'), 'Yılmaz');
    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ayse@example.edu');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'gizli1234');
    await fireEvent.changeText(screen.getByLabelText('Parola tekrarı'), 'gizli1234');
    await fireEvent.press(screen.getByRole('checkbox'));

    await fireEvent.press(screen.getByRole('button', { name: 'Kayıt Ol' }));
    await waitFor(() => {
      expect(screen.getByText('Güvenlik doğrulamasını tamamlayın.')).toBeTruthy();
    });
    expect(signUp).not.toHaveBeenCalled();

    await solveChallenge();
    await fireEvent.press(screen.getByRole('button', { name: 'Kayıt Ol' }));
    await waitFor(() => {
      expect(signUp).toHaveBeenCalledWith({
        firstName: 'Ayşe',
        lastName: 'Yılmaz',
        email: 'ayse@example.edu',
        password: 'gizli1234',
        acceptTerms: true,
        captchaToken: 'test-captcha-token',
      });
    });
  });

  test('password reset blocks and forwards the challenge token', async () => {
    const requestPasswordReset = jest.fn().mockResolvedValue(ok(undefined));
    const repo = createRepo({ requestPasswordReset });
    await renderScreen(<ResetPasswordScreen authRepo={repo} />);

    expect(screen.getByTestId('reset-password-turnstile')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.press(screen.getByRole('button', { name: 'Sıfırlama Bağlantısı Gönder' }));
    await waitFor(() => {
      expect(screen.getByText('Güvenlik doğrulamasını tamamlayın.')).toBeTruthy();
    });
    expect(requestPasswordReset).not.toHaveBeenCalled();

    await solveChallenge();
    await fireEvent.press(screen.getByRole('button', { name: 'Sıfırlama Bağlantısı Gönder' }));
    await waitFor(() => {
      expect(requestPasswordReset).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'ogrenci@beun.edu.tr',
          captchaToken: 'test-captcha-token',
        }),
      );
    });
  });

  test('verification resend blocks and forwards the challenge token', async () => {
    const resendVerificationEmail = jest.fn().mockResolvedValue(ok(undefined));
    const repo = createRepo({ resendVerificationEmail });
    await renderScreen(<VerifyEmailScreen email="ogrenci@beun.edu.tr" authRepo={repo} />);

    expect(screen.getByTestId('verify-email-turnstile')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('verify-resend-btn'));
    await waitFor(() => {
      expect(screen.getByText('Güvenlik doğrulamasını tamamlayın.')).toBeTruthy();
    });
    expect(resendVerificationEmail).not.toHaveBeenCalled();

    await solveChallenge();
    await fireEvent.press(screen.getByTestId('verify-resend-btn'));
    await waitFor(() => {
      expect(resendVerificationEmail).toHaveBeenCalledWith('ogrenci@beun.edu.tr', {
        captchaToken: 'test-captcha-token',
      });
    });
  });
});
