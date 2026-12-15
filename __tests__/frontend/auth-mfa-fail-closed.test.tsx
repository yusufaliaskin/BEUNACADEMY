import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok } from '@/contracts/errors';
import type { AuthSession } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { LoginScreen } from '@/features/auth/ui/LoginScreen';
import { AuthCallbackScreen } from '@/features/auth/ui/AuthCallbackScreen';

const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: mockReplace, back: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({}),
}));

const baseSession: AuthSession = {
  user: {
    id: 'user-1',
    email: 'test@beun.edu.tr',
    emailConfirmedAt: '2026-12-01T00:00:00.000Z',
    providers: ['email'],
  },
  role: 'user',
  expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 60,
  isOfflineCached: false,
};

const activeQueryClients: QueryClient[] = [];

function renderAuth(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  activeQueryClients.push(qc);
  return render(
    <QueryClientProvider client={qc}>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, right: 0, bottom: 0, left: 0 },
        }}
      >
        <ThemeProvider initialPreference="light" initialReduceMotion>
          <AuthGateProvider>{ui}</AuthGateProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

describe('A02-NEW-07 MFA status lookup fail-closed', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    while (activeQueryClients.length > 0) {
      activeQueryClients.pop()?.clear();
    }
  });

  it('fails closed on LoginScreen when getPendingMfa returns an error result', async () => {
    const signOut = jest.fn().mockResolvedValue(ok(undefined));
    const repo = {
      getSession: jest.fn().mockResolvedValue(ok(null)),
      onAuthStateChange: jest.fn().mockReturnValue(() => undefined),
      signInWithPassword: jest.fn().mockResolvedValue(ok(baseSession)),
      getPendingMfa: jest.fn().mockResolvedValue(
        err(new AppError({ code: 'NETWORK', messageKey: 'mfa', safeMessage: 'MFA durumu alınamadı.', retryable: true })),
      ),
      signOut,
    } as unknown as AuthRepository;

    await renderAuth(<LoginScreen authRepo={repo} />);

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'test@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'Secret123!');
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => expect(screen.getByText('MFA durumu alınamadı.')).toBeTruthy());
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('fails closed on LoginScreen when getPendingMfa throws', async () => {
    const signOut = jest.fn().mockResolvedValue(ok(undefined));
    const repo = {
      getSession: jest.fn().mockResolvedValue(ok(null)),
      onAuthStateChange: jest.fn().mockReturnValue(() => undefined),
      signInWithPassword: jest.fn().mockResolvedValue(ok(baseSession)),
      getPendingMfa: jest.fn().mockRejectedValue(new Error('mfa timeout')),
      signOut,
    } as unknown as AuthRepository;

    await renderAuth(<LoginScreen authRepo={repo} />);

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'test@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'Secret123!');
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('fails closed on AuthCallbackScreen when getPendingMfa returns an error result', async () => {
    const signOut = jest.fn().mockResolvedValue(ok(undefined));
    const repo = {
      getSession: jest.fn().mockResolvedValue(ok(null)),
      onAuthStateChange: jest.fn().mockReturnValue(() => undefined),
      exchangeAuthCode: jest.fn().mockResolvedValue(ok(baseSession)),
      getPendingMfa: jest.fn().mockResolvedValue(
        err(new AppError({ code: 'NETWORK', messageKey: 'mfa', safeMessage: 'MFA kontrolü başarısız.', retryable: true })),
      ),
      signOut,
    } as unknown as AuthRepository;

    await renderAuth(<AuthCallbackScreen authRepo={repo} callbackUrl="beunacademy://auth/callback?code=abc" />);

    await waitFor(() => expect(screen.getByText('MFA kontrolü başarısız.')).toBeTruthy());
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
