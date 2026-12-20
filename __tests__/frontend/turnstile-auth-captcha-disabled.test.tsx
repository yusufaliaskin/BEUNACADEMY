import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ok } from '@/contracts/errors';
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
  return {
    ...actual,
    env: { ...actual.env, turnstileSiteKey: undefined, EXPO_PUBLIC_TURNSTILE_SITE_KEY: undefined },
  };
});

jest.mock('react-native-webview', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  const MockWebView = (props: Record<string, unknown>) =>
    ReactModule.createElement(View, { ...props, testID: 'mock-turnstile-webview' });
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

describe('Auth screens with the CAPTCHA disabled', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;
  });

  test('login renders no widget and signs in without a captcha token', async () => {
    const signIn = jest.fn().mockResolvedValue(ok(session));
    const repo = createRepo({ signInWithPassword: signIn });
    await renderScreen(<LoginScreen authRepo={repo} />);

    expect(screen.queryByTestId('login-turnstile')).toBeNull();
    expect(screen.queryByTestId('mock-turnstile-webview')).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'gizli1234');
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => {
      expect(signIn).toHaveBeenCalledWith({
        email: 'ogrenci@beun.edu.tr',
        password: 'gizli1234',
      });
    });
  });

  test('register renders no widget and signs up without a captcha token', async () => {
    const signUp = jest.fn().mockResolvedValue(ok({ requiresEmailVerification: true, session: null }));
    const repo = createRepo({ signUp });
    await renderScreen(<RegisterScreen authRepo={repo} accessPolicyMode="open" />);

    expect(screen.queryByTestId('register-turnstile')).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('Ad'), 'Ayşe');
    await fireEvent.changeText(screen.getByLabelText('Soyad'), 'Yılmaz');
    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ayse@example.edu');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'gizli1234');
    await fireEvent.changeText(screen.getByLabelText('Parola tekrarı'), 'gizli1234');
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: 'Kayıt Ol' }));

    await waitFor(() => {
      expect(signUp).toHaveBeenCalledWith({
        firstName: 'Ayşe',
        lastName: 'Yılmaz',
        email: 'ayse@example.edu',
        password: 'gizli1234',
        acceptTerms: true,
      });
    });
  });

  test('password reset renders no widget and requests the link without a captcha token', async () => {
    const requestPasswordReset = jest.fn().mockResolvedValue(ok(undefined));
    const repo = createRepo({ requestPasswordReset });
    await renderScreen(<ResetPasswordScreen authRepo={repo} />);

    expect(screen.queryByTestId('reset-password-turnstile')).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.press(screen.getByRole('button', { name: 'Sıfırlama Bağlantısı Gönder' }));

    await waitFor(() => {
      expect(requestPasswordReset).toHaveBeenCalledTimes(1);
    });
    const payload = requestPasswordReset.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.email).toBe('ogrenci@beun.edu.tr');
    expect('captchaToken' in payload).toBe(false);
  });

  test('verification resend renders no widget and resends without a captcha token', async () => {
    const resendVerificationEmail = jest.fn().mockResolvedValue(ok(undefined));
    const repo = createRepo({ resendVerificationEmail });
    await renderScreen(<VerifyEmailScreen email="ogrenci@beun.edu.tr" authRepo={repo} />);

    expect(screen.queryByTestId('verify-email-turnstile')).toBeNull();

    await fireEvent.press(screen.getByTestId('verify-resend-btn'));
    await waitFor(() => {
      expect(resendVerificationEmail).toHaveBeenCalledWith('ogrenci@beun.edu.tr');
    });
  });
});
