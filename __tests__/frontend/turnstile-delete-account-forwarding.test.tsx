import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ok } from '@/contracts/errors';
import type { AuthSession, UserProfile } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { DELETE_CONFIRMATION_PHRASE } from '@/features/settings/ui/DeleteAccountDialog';
import { SettingsScreen } from '@/features/settings/ui/SettingsScreen';
import { PrivacyScreen } from '@/features/privacy/ui/PrivacyScreen';

/**
 * Wave 2B: the solved challenge must survive the hop from the dialog to the
 * repository. These suites render the host screens, not the dialog in isolation.
 */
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

const mockPrivacyDeleteAccount = jest.fn();

jest.mock('@/features/auth/data/supabaseAuthRepository', () => ({
  SupabaseAuthRepository: class {
    deleteAccount(...args: unknown[]) {
      return mockPrivacyDeleteAccount(...args);
    }
  },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  usePathname: () => '/settings',
}));

jest.mock('@/features/privacy/data/privacyRepository', () => ({
  exportAccountData: jest.fn(),
  createPrivacyRequest: jest.fn(),
  listPrivacyRequests: jest.fn().mockResolvedValue([]),
  getPrivacyPreferences: jest.fn().mockResolvedValue({ analyticsOptIn: false, marketingOptIn: false }),
  updatePrivacyPreferences: jest.fn(),
}));

jest.mock('@/features/learning/data/learningInsightsRepository', () => ({
  getLearningStats: jest.fn().mockResolvedValue({
    enrolledCourses: 3,
    completedCourses: 3,
    completedLessons: 45,
    totalQuizAttempts: 5,
    passedQuizzes: 5,
  }),
}));

jest.mock('@/features/learning/data/studySessionRepository', () => ({
  getStudyProgress: jest.fn().mockResolvedValue({
    weekMinutes: 120,
    todayMinutes: 25,
    streakDays: 4,
    dailyMinutes: [],
  }),
}));

jest.mock('@/features/notifications/data/announcementsRepository', () => ({
  listAnnouncements: jest.fn().mockResolvedValue([]),
}));

const baseSession: AuthSession = {
  user: {
    id: 'user-1',
    email: 'ogrenci@beun.edu.tr',
    emailConfirmedAt: '2026-11-01T10:00:00Z',
    // No password-backed provider: the dialog asks for the phrase only.
    providers: [],
  },
  expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
  isOfflineCached: false,
};

const baseProfile: UserProfile = {
  id: 'user-1',
  displayName: 'Ayşe Yılmaz',
  username: 'ayseyilmaz',
  avatarId: null,
  avatarUrl: null,
  bio: 'Bilgisayar Mühendisliği',
  role: 'user',
  onboardingCompleted: true,
  onboardingStep: 3,
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: '2026-11-10T10:00:00Z',
};

const activeQueryClients: QueryClient[] = [];

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  activeQueryClients.push(queryClient);

  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ThemeProvider initialPreference="light">
        <AuthGateProvider initialStatus="authenticated" initialSession={baseSession}>
          <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

async function solveChallenge(token: string): Promise<void> {
  const handler = mockWebViewProps.onMessage as (event: { nativeEvent: { data: string } }) => void;
  await act(async () => {
    handler({ nativeEvent: { data: JSON.stringify({ type: 'token', token }) } });
  });
}

async function fillConfirmationPhrase(): Promise<void> {
  await fireEvent.changeText(
    screen.getByLabelText('Hesap Silme Onay İfadesi'),
    DELETE_CONFIRMATION_PHRASE,
  );
}

function createSettingsAuthRepo(): AuthRepository {
  return {
    getSession: jest.fn().mockResolvedValue(ok(baseSession)),
    onAuthStateChange: jest.fn().mockReturnValue(() => undefined),
    signInWithPassword: jest.fn(),
    signUp: jest.fn(),
    requestPasswordReset: jest.fn(),
    updatePassword: jest.fn(),
    exchangeAuthCode: jest.fn(),
    signOut: jest.fn().mockResolvedValue(ok(undefined)),
    deleteAccount: jest.fn().mockResolvedValue(ok(undefined)),
  } as unknown as AuthRepository;
}

describe('delete-account captchaToken forwarding to the repository', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWebViewProps = {};
    mockPrivacyDeleteAccount.mockResolvedValue(ok(undefined));
  });

  afterEach(() => {
    while (activeQueryClients.length > 0) {
      activeQueryClients.pop()?.clear();
    }
  });

  test('SettingsScreen forwards the solved captchaToken to authRepo.deleteAccount', async () => {
    const authRepo = createSettingsAuthRepo();
    const profileRepo = { getProfile: jest.fn().mockResolvedValue(ok(baseProfile)) } as never;

    await renderWithProviders(
      <SettingsScreen authRepo={authRepo} profileRepo={profileRepo} accountId="user-1" />,
    );

    await fireEvent.press(screen.getByTestId('settings-delete-account-row'));
    const dialog = screen.getByTestId('delete-account-dialog');
    expect(dialog).toBeTruthy();

    await fillConfirmationPhrase();
    await solveChallenge('settings-captcha-token');
    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));

    await waitFor(() => expect(authRepo.deleteAccount).toHaveBeenCalledTimes(1));
    const input = (authRepo.deleteAccount as jest.Mock).mock.calls[0]?.[0] as Record<string, unknown>;
    expect(input.captchaToken).toBe('settings-captcha-token');
    expect(input.confirmationPhrase).toBe(DELETE_CONFIRMATION_PHRASE);
  });

  test('PrivacyScreen forwards the solved captchaToken to authRepo.deleteAccount', async () => {
    await renderWithProviders(<PrivacyScreen />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Hesap Silme Talebi' })).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Hesap Silme Talebi' }));
    expect(screen.getByTestId('delete-account-dialog')).toBeTruthy();

    await fillConfirmationPhrase();
    await solveChallenge('privacy-captcha-token');
    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));

    await waitFor(() => expect(mockPrivacyDeleteAccount).toHaveBeenCalledTimes(1));
    const input = mockPrivacyDeleteAccount.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(input.captchaToken).toBe('privacy-captcha-token');
    expect(input.confirmationPhrase).toBe(DELETE_CONFIRMATION_PHRASE);
  });
});
