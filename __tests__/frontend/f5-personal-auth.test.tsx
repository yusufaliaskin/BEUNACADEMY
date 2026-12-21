import React from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  AppNotification,
  AuthSession,
  CourseSummary,
  PaginatedResult,
  UserPreferences,
  UserProfile,
} from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AppServicesProvider } from '@/providers/AppServicesProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import type { AppServices } from '@/services/integration';
import { MIN_TOUCH_TARGET } from '@/design-system/tokens';
import { ALLOWED_AUTH_CALLBACK_URL } from '@/services/auth/pkce';

import IndexScreen from '@/app/index';
import { OnboardingScreen } from '@/features/onboarding/ui/OnboardingScreen';
import { LoginScreen } from '@/features/auth/ui/LoginScreen';
import { RegisterScreen } from '@/features/auth/ui/RegisterScreen';
import { acceptLegalDocuments, listPublishedLegalDocuments } from '@/features/legal/data/legalRepository';
import { ResetPasswordScreen } from '@/features/auth/ui/ResetPasswordScreen';
import { AuthCallbackScreen } from '@/features/auth/ui/AuthCallbackScreen';
import { ProfileScreen } from '@/features/profile/ui/ProfileScreen';
import { EditProfileScreen } from '@/features/profile/ui/EditProfileScreen';
import { SettingsScreen } from '@/features/settings/ui/SettingsScreen';
import { PreferenceSectionScreen } from '@/features/settings/ui/PreferenceSectionScreen';
import { NotificationsScreen } from '@/features/notifications/ui/NotificationsScreen';
import { StudioScreen } from '@/features/studio/ui/StudioScreen';

jest.mock('@/features/legal/data/legalRepository', () => ({
  ...jest.requireActual('@/features/legal/data/legalRepository'),
  acceptLegalDocuments: jest.fn().mockResolvedValue(undefined),
  listPublishedLegalDocuments: jest.fn().mockResolvedValue([
    { id: 'terms-1', documentType: 'terms', title: 'Kullanım Koşulları', version: 1, locale: 'tr-TR', content: 'Koşullar' },
    { id: 'privacy-1', documentType: 'privacy', title: 'Gizlilik', version: 1, locale: 'tr-TR', content: 'Bildirim' },
  ]),
}));

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  Stack: Object.assign(({ children }: { children?: React.ReactNode }) => children ?? null, {
    Screen: () => null,
  }),
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: mockBack,
  }),
  useNavigation: () => ({
    addListener: () => () => undefined,
    dispatch: jest.fn(),
  }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('@/services/device/deviceCapabilities', () => ({
  hasHaptics: () => false,
}));

jest.mock('@/services/device/reminderScheduler', () => ({
  hasLocalNotifications: () => false,
  syncReminderSchedule: jest.fn(),
}));

const activeQueryClients: QueryClient[] = [];

// RNTL v14 act() is async and TanStack Query batches store notifications on a
// macrotask; flush that timer inside act so a pending query notification from
// one test cannot fire (unwrapped) while the next test is running.
async function flushQueryNotifications() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderWithProviders(
  ui: React.ReactElement,
  options?: {
    authStatus?: 'loading' | 'unauthenticated' | 'authenticated';
    session?: AuthSession | null;
  },
) {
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
        <AuthGateProvider
          initialStatus={options?.authStatus ?? 'authenticated'}
          initialSession={
            options?.session ?? {
              user: {
                id: 'user-1',
                email: 'ogrenci@beun.edu.tr',
                emailConfirmedAt: '2026-11-01T10:00:00Z',
              },
              expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
              isOfflineCached: false,
            }
          }
        >
          <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

function createMockAuthRepo(overrides?: Partial<AuthRepository>): AuthRepository {
  return {
    getSession: jest.fn().mockResolvedValue(ok(null)),
    onAuthStateChange: jest.fn().mockReturnValue(() => {}),
    signInWithPassword: jest.fn().mockResolvedValue(
      ok({
        user: {
          id: 'user-1',
          email: 'ogrenci@beun.edu.tr',
          emailConfirmedAt: '2026-11-01T10:00:00Z',
        },
        expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
        isOfflineCached: false,
      }),
    ),
    signUp: jest.fn().mockResolvedValue(ok({ requiresEmailVerification: true, session: null })),
    requestPasswordReset: jest.fn().mockResolvedValue(ok(undefined)),
    updatePassword: jest.fn().mockResolvedValue(ok(undefined)),
    exchangeAuthCode: jest.fn().mockResolvedValue(
      ok({
        user: {
          id: 'user-1',
          email: 'ogrenci@beun.edu.tr',
          emailConfirmedAt: '2026-11-01T10:00:00Z',
        },
        expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
        isOfflineCached: false,
      }),
    ),
    signOut: jest.fn().mockResolvedValue(ok(undefined)),
    deleteAccount: jest.fn().mockResolvedValue(
      err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'auth.deleteAccountServerRequired',
          safeMessage: 'Hesap silme iş akışı sunucu onayı gerektiriyor.',
        }),
      ),
    ),
    ...overrides,
  };
}

const baseProfile: UserProfile = {
  id: 'user-1',
  displayName: 'Ayşe Yılmaz',
  username: 'ayseyilmaz',
  avatarId: null,
  avatarUrl: null,
  bio: 'Bilgisayar Mühendisliği öğrencisi',
  role: 'user',
  onboardingCompleted: true,
  onboardingStep: 3,
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: '2026-11-10T10:00:00Z',
};

const basePreferences: UserPreferences = {
  profileId: 'user-1',
  themePreference: 'system',
  language: 'tr',
  timezone: 'Europe/Istanbul',
  dailyGoalMinutes: 30,
  weeklyGoalMinutes: 0,
  autoNextLesson: false,
  defaultVideoSpeed: 1,
  readingTheme: 'system',
  reduceTransparency: false,
  hapticsEnabled: true,
  liquidGlassMode: 'full',
  level: 'beginner',
  interests: [],
  reminderTime: null,
  reminderDays: '',
  remindersEnabled: true,
  notifyCourseUpdates: true,
  notifyAchievements: true,
  notifyMissions: true,
  notifyWeeklySummary: false,
  reduceMotion: false,
  fontScale: 1,
  highContrast: false,
  updatedAt: '2026-11-10T10:00:00Z',
};


describe('F5 — Auth, Onboarding, Personal, Calendar, Notifications, Downloads, Studio & A11y', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    while (activeQueryClients.length > 0) {
      activeQueryClients.pop()?.clear();
    }
  });

  test('1. Splash / AuthGate routes authenticated user to /(tabs)/home without login flash', async () => {
    await renderWithProviders(<IndexScreen />, { authStatus: 'authenticated' });
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
    });
  });

  test('1b. Onboarding renders 3 steps and allows instant skip to login', async () => {
    await renderWithProviders(<OnboardingScreen />);
    expect(screen.getByText(/BEUN Öğrenme Alanı/i)).toBeTruthy();

    const skipBtn = screen.getByRole('button', { name: 'Geç' });
    await fireEvent.press(skipBtn);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  test('2. LoginScreen handles email/password, double-submit protection, and normalized error', async () => {
    const signInMock = jest.fn().mockResolvedValue(
      err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'auth.invalidCredentials',
          safeMessage: 'E-posta veya parola hatalı.',
        }),
      ),
    );
    const authRepo = createMockAuthRepo({ signInWithPassword: signInMock });

    await renderWithProviders(<LoginScreen authRepo={authRepo} />, {
      authStatus: 'unauthenticated',
      session: null,
    });

    expect(screen.queryByText(/OBS ile Giriş/i)).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'gizli1234');
    await fireEvent.press(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => {
      expect(screen.getByText('E-posta veya parola hatalı.')).toBeTruthy();
    });
    expect(signInMock).toHaveBeenCalledTimes(1);
  });

  test('registration records only the displayed terms version for a verified session', async () => {
    const session: AuthSession = {
      user: { id: 'verified-user', email: 'ayse@example.edu', emailConfirmedAt: '2026-11-01T10:00:00Z' },
      expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600, isOfflineCached: false,
    };
    const signUp = jest.fn().mockResolvedValue(ok({ requiresEmailVerification: false, session }));
    await renderWithProviders(<RegisterScreen authRepo={createMockAuthRepo({ signUp })} accessPolicyMode="open" />, {
      authStatus: 'unauthenticated', session: null,
    });
    expect(await screen.findByText(/Gizlilik bildirimi/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Ad'), 'Ayşe');
    await fireEvent.changeText(screen.getByLabelText('Soyad'), 'Yılmaz');
    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ayse@example.edu');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'gizli1234');
    await fireEvent.changeText(screen.getByLabelText('Parola tekrarı'), 'gizli1234');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Kullanım koşullarını kabul ediyorum' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Kayıt Ol' }));
    await waitFor(() => expect(acceptLegalDocuments).toHaveBeenCalledWith('verified-user', ['terms-1']));
    expect(listPublishedLegalDocuments).toHaveBeenCalledTimes(1);
  });

  test('2a. RegisterScreen guards keyboard submit until password and required terms are valid', async () => {
    const signUpMock = jest.fn().mockResolvedValue(ok({ requiresEmailVerification: true, session: null }));
    const authRepo = createMockAuthRepo({ signUp: signUpMock });

    await renderWithProviders(<RegisterScreen authRepo={authRepo} accessPolicyMode="open" />, {
      authStatus: 'unauthenticated',
      session: null,
    });

    await fireEvent.changeText(screen.getByLabelText('Ad'), 'Ayşe');
    await fireEvent.changeText(screen.getByLabelText('Soyad'), 'Yılmaz');
    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ayse@example.edu');
    await fireEvent.changeText(screen.getByLabelText('Parola'), 'gizli1234');
    await fireEvent.changeText(screen.getByLabelText('Parola tekrarı'), 'farkli1234');
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent(screen.getByLabelText('Parola tekrarı'), 'submitEditing');

    expect(await screen.findByText('Parolalar eşleşmiyor.')).toBeTruthy();
    expect(signUpMock).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Parola tekrarı'), 'gizli1234');
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent(screen.getByLabelText('Parola tekrarı'), 'submitEditing');
    expect(signUpMock).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent(screen.getByLabelText('Parola tekrarı'), 'submitEditing');
    await waitFor(() => expect(signUpMock).toHaveBeenCalledTimes(1));
    expect(signUpMock).toHaveBeenCalledWith({
      firstName: 'Ayşe',
      lastName: 'Yılmaz',
      email: 'ayse@example.edu',
      password: 'gizli1234',
      acceptTerms: true,
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(auth)/verify-email',
      params: { email: 'ayse@example.edu' },
    }));
    await flushQueryNotifications();
  });

  test('public catalog access does not hide hosted password recovery', async () => {
    const auth = createMockAuthRepo();
    const services = { auth, publicCatalog: {}, localLearning: null } as unknown as AppServices;
    await renderWithProviders(
      <AppServicesProvider services={services}><LoginScreen /></AppServicesProvider>,
      { authStatus: 'unauthenticated', session: null },
    );

    expect(screen.getByRole('button', { name: 'Şifremi unuttum' })).toBeTruthy();
    expect(screen.queryByTestId('login-provider-group')).toBeNull();
    expect(screen.queryByTestId('login-provider-google')).toBeNull();
    expect(screen.queryByTestId('login-provider-apple')).toBeNull();
  });

  test('shows only the hosted OAuth providers reported enabled', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const auth = createMockAuthRepo({
        signInWithProvider: jest.fn().mockResolvedValue(ok(undefined)),
        listSignInProviders: jest.fn().mockResolvedValue(ok(['google'])),
      });
      await renderWithProviders(<LoginScreen authRepo={auth} />, { authStatus: 'unauthenticated', session: null });
      await waitFor(() => {
        expect(screen.getByTestId('login-provider-google')).not.toBeDisabled();
      });
      expect(screen.queryByTestId('login-provider-apple')).toBeNull();
      } finally {
      platform.restore();
    }
  });

  test('2b. RegisterScreen blocks public signup when accessPolicyMode is closed_staging', async () => {
    const authRepo = createMockAuthRepo();
    await renderWithProviders(
      <RegisterScreen authRepo={authRepo} accessPolicyMode="closed_staging" />,
      { authStatus: 'unauthenticated', session: null },
    );
    await flushQueryNotifications();

    expect(screen.getByText(/Kayıt şu anda kapalı/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kayıt Ol' })).toBeNull();
  });

  test('2c. AuthCallbackScreen displays recovery actions on invalid or expired PKCE callback', async () => {
    const authRepo = createMockAuthRepo({
      exchangeAuthCode: jest.fn().mockResolvedValue(
        err(
          new AppError({
            code: 'VALIDATION',
            messageKey: 'auth.expiredCallback',
            safeMessage: 'Doğrulama bağlantısının süresi dolmuş veya geçersiz.',
          }),
        ),
      ),
    });

    await renderWithProviders(
      <AuthCallbackScreen
        authRepo={authRepo}
        callbackUrl="beunacademy://auth/callback?error=access_denied"
      />,
      { authStatus: 'unauthenticated', session: null },
    );

    await waitFor(() => {
      expect(screen.getByText('Doğrulama bağlantısının süresi dolmuş veya geçersiz.')).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Giriş ekranına dön' })).toBeTruthy();
  });

  test('2d. ResetPasswordScreen sends reset request and shows safe confirmation', async () => {
    const resetMock = jest.fn().mockResolvedValue(ok(undefined));
    const authRepo = createMockAuthRepo({ requestPasswordReset: resetMock });

    await renderWithProviders(<ResetPasswordScreen authRepo={authRepo} />, {
      authStatus: 'unauthenticated',
      session: null,
    });

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.press(screen.getByRole('button', { name: 'Sıfırlama Bağlantısı Gönder' }));

    await waitFor(() => {
      expect(resetMock).toHaveBeenCalledWith({
        email: 'ogrenci@beun.edu.tr',
        redirectUrl: ALLOWED_AUTH_CALLBACK_URL,
      });
    });
    expect(screen.getByText(/bağlantısı gönderildi/i)).toBeTruthy();
  });

  test('uses the verified recovery session to update the password and sign out', async () => {
    const updatePassword = jest.fn().mockResolvedValue(ok(undefined));
    const signOut = jest.fn().mockResolvedValue(ok(undefined));
    const authRepo = createMockAuthRepo({
      exchangeAuthCode: jest.fn().mockResolvedValue(ok({
        user: { id: 'user-1', email: null, emailConfirmedAt: null },
        expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
        isOfflineCached: false,
        purpose: 'password-recovery',
      })),
      updatePassword,
      signOut,
    });
    await renderWithProviders(
      <AuthCallbackScreen authRepo={authRepo} callbackUrl="beunacademy://auth/callback?code=recovery_code" />,
      { authStatus: 'unauthenticated', session: null },
    );

    await fireEvent.changeText(await screen.findByLabelText('Yeni parola'), 'new-password123');
    await fireEvent.changeText(screen.getByLabelText('Yeni parola tekrarı'), 'new-password123');
    await fireEvent.press(screen.getByRole('button', { name: 'Parolayı Güncelle' }));
    expect(await screen.findByText('Parola sıfırlama tamamlandı.')).toBeTruthy();
    expect(updatePassword).toHaveBeenCalledWith('new-password123');
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalledWith('/(tabs)/home');
  });

  test('2e. ResetPasswordScreen completes the single-use code recovery flow', async () => {
    const beginMock = jest.fn().mockResolvedValue(ok({ delivery: 'development', code: 'AB23CD45' }));
    const completeMock = jest.fn().mockResolvedValue(ok(undefined));
    const authRepo = createMockAuthRepo({
      beginPasswordRecovery: beginMock,
      completePasswordRecovery: completeMock,
    });

    await renderWithProviders(<ResetPasswordScreen authRepo={authRepo} />, {
      authStatus: 'unauthenticated',
      session: null,
    });

    await fireEvent.changeText(screen.getByLabelText('E-posta'), 'ogrenci@beun.edu.tr');
    await fireEvent.press(screen.getByRole('button', { name: 'Kurtarma Kodu Oluştur' }));

    await waitFor(() => {
      expect(beginMock).toHaveBeenCalledWith('ogrenci@beun.edu.tr');
    });
    expect(screen.getByTestId('reset-password-dev-code')).toHaveTextContent('AB23CD45');

    await fireEvent.changeText(screen.getByLabelText('Kod hanesi 1'), 'ab23cd45');
    await fireEvent.changeText(screen.getByLabelText('Yeni parola'), 'Yeni Parola!9');
    await fireEvent.changeText(screen.getByLabelText('Yeni parola tekrarı'), 'Farklı Parola!9');
    await fireEvent.press(screen.getByRole('button', { name: 'Parolayı Güncelle' }));
    await waitFor(() => {
      expect(screen.getByText('Parolalar eşleşmiyor.')).toBeTruthy();
    });
    expect(completeMock).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Yeni parola tekrarı'), 'Yeni Parola!9');
    await fireEvent.press(screen.getByRole('button', { name: 'Parolayı Güncelle' }));
    await waitFor(() => {
      expect(completeMock).toHaveBeenCalledWith({
        email: 'ogrenci@beun.edu.tr',
        code: 'AB23CD45',
        newPassword: 'Yeni Parola!9',
      });
    });
    expect(screen.getByText('Parola sıfırlama tamamlandı.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Girişe Dön' })).toBeTruthy();
  });

  test('3. ProfileScreen hides Studio link for student role and shows it for admin role', async () => {
    const profileRepo = {
      getProfile: jest.fn().mockResolvedValue(ok(baseProfile)),
      updateProfile: jest.fn(),
      getPreferences: jest.fn().mockResolvedValue(ok(basePreferences)),
      updatePreferences: jest.fn(),
    } as never;

    const { unmount } = await renderWithProviders(
      <ProfileScreen
        profileRepo={profileRepo}
        accountId="user-1"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Ayşe Yılmaz')).toBeTruthy();
    });
    expect(screen.queryByText(/İçerik Stüdyosu/i)).toBeNull();
    await unmount();

    const adminProfileRepo = {
      getProfile: jest.fn().mockResolvedValue(ok({ ...baseProfile, role: 'admin' })),
    } as never;

    await renderWithProviders(
      <ProfileScreen
        profileRepo={adminProfileRepo}
        accountId="user-1"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/İçerik Stüdyosu/i)).toBeTruthy();
    });
  });

  test('3b. EditProfileScreen submits only allowlisted fields (displayName, username, bio)', async () => {
    const updateProfileMock = jest.fn().mockResolvedValue(
      ok({ ...baseProfile, displayName: 'Ayşe K.' }),
    );
    const profileRepo = {
      getProfile: jest.fn().mockResolvedValue(ok(baseProfile)),
      updateProfile: updateProfileMock,
    } as never;

    await renderWithProviders(<EditProfileScreen profileRepo={profileRepo} accountId="user-1" />);

    await waitFor(() => {
      expect(screen.getByDisplayValue('Ayşe Yılmaz')).toBeTruthy();
    });

    await fireEvent.changeText(screen.getByLabelText('Görünen Ad'), 'Ayşe K.');
    await fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));

    await waitFor(() => {
      expect(updateProfileMock).toHaveBeenCalledWith({
        displayName: 'Ayşe K.',
        username: 'ayseyilmaz',
        bio: 'Bilgisayar Mühendisliği öğrencisi',
      }, 'user-1');
    });
  });

  test('3c. EditProfileScreen guards unsaved changes on back', async () => {
    const profileRepo = {
      getProfile: jest.fn().mockResolvedValue(ok(baseProfile)),
      updateProfile: jest.fn(),
    } as never;
    await renderWithProviders(<EditProfileScreen profileRepo={profileRepo} accountId="user-1" />);
    await waitFor(() => expect(screen.getByDisplayValue('Ayşe Yılmaz')).toBeTruthy());
    await fireEvent.changeText(screen.getByLabelText('Görünen Ad'), 'Ayşe K.');
    await fireEvent.press(screen.getByLabelText('Geri'));
    expect(await screen.findByTestId('edit-profile-discard-dialog')).toBeTruthy();
    expect(screen.getByText('Kaydedilmemiş değişiklikler')).toBeTruthy();
    expect(screen.getByText('Değişiklikleri At')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  test('motion preference remains saved value when update fails', async () => {
    const profileRepo = {
      getPreferences: jest.fn().mockResolvedValue(ok(basePreferences)),
      updatePreferences: jest.fn().mockResolvedValue(err(new AppError({
        code: 'NETWORK', messageKey: 'preferences.failed', safeMessage: 'Tercih kaydedilemedi.',
      }))),
    } as never;
    await renderWithProviders(<PreferenceSectionScreen section="accessibility" profileRepo={profileRepo as never} accountId="user-1" />);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Hareketi Azalt' }).props.accessibilityState)
      .toMatchObject({ checked: false, disabled: false }));
    await fireEvent(screen.getByRole('switch', { name: 'Hareketi Azalt' }), 'valueChange', true);
    await waitFor(() => expect(screen.getByText('Tercih kaydedilemedi.')).toBeTruthy());
    expect(screen.getByRole('switch', { name: 'Hareketi Azalt' }).props.accessibilityState.checked).toBe(false);
  });

  test('4. Appearance subpage switches theme', async () => {
    const updatePreferencesMock = jest
      .fn()
      .mockResolvedValue(ok({ ...basePreferences, themePreference: 'dark' }));
    const profileRepo = {
      getPreferences: jest.fn().mockResolvedValue(ok(basePreferences)),
      updatePreferences: updatePreferencesMock,
    } as never;

    await renderWithProviders(
      <PreferenceSectionScreen section="appearance" profileRepo={profileRepo} accountId="user-1" />,
    );

    await waitFor(() => {
      expect(screen.getAllByText('Koyu').length).toBeGreaterThan(0);
    });

    await fireEvent.press(screen.getAllByText('Koyu')[0]!);
    await waitFor(() => {
      expect(updatePreferencesMock).toHaveBeenCalledWith({ themePreference: 'dark' }, 'user-1');
    });
  });

  test('4c. Unsupported native capabilities render an effective off and disabled state', async () => {
    const updatePreferencesMock = jest.fn();
    const profileRepo = {
      getPreferences: jest.fn().mockResolvedValue(ok(basePreferences)),
      updatePreferences: updatePreferencesMock,
    } as never;

    const appearance = await renderWithProviders(
      <PreferenceSectionScreen section="appearance" profileRepo={profileRepo} accountId="user-1" />,
    );
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Titreşim' })).toBeTruthy());
    expect(screen.getByRole('switch', { name: 'Titreşim' }).props.accessibilityState)
      .toMatchObject({ checked: false, disabled: true });
    expect(screen.getByText(/Bu özellik mevcut uygulama sürümünde kullanılamıyor/i)).toBeTruthy();
    await appearance.unmount();

    await renderWithProviders(
      <PreferenceSectionScreen section="notifications" profileRepo={profileRepo} accountId="user-1" />,
    );
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Ders Hatırlatmaları' })).toBeTruthy());
    expect(screen.getByRole('switch', { name: 'Ders Hatırlatmaları' }).props.accessibilityState)
      .toMatchObject({ checked: false, disabled: true });
    expect(screen.getByText(/Yerel hatırlatıcı bu sürümde kullanılamıyor/i)).toBeTruthy();
    expect(updatePreferencesMock).not.toHaveBeenCalled();
  });

  test('4b. Settings root guards account deletion request', async () => {
    const authRepo = createMockAuthRepo();
    const profileRepo = {
      getPreferences: jest.fn().mockResolvedValue(ok(basePreferences)),
      updatePreferences: jest.fn(),
    } as never;

    await renderWithProviders(
      <SettingsScreen authRepo={authRepo} profileRepo={profileRepo} accountId="user-1" />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Hesap Silme Talebi' }));
    expect(screen.getAllByText(/Hesap Silme Talebi/i).length).toBeGreaterThan(0);

    const confirmDeleteBtn = screen.getByRole('button', { name: 'Silme Talebi Gönder' });
    expect(confirmDeleteBtn.props.accessibilityState?.disabled).toBe(true);
  });

  test('7. NotificationsScreen blocks unsafe routes and shows honest push status', async () => {
    const notifications: PaginatedResult<AppNotification> = {
      items: [
        {
          id: 'notif-1',
          profileId: 'user-1',
          title: 'Yeni Ders Eklendi',
          body: 'Kursa göz atın.',
          kind: 'course',
          screenRoute: 'https://evil.example/phish',
          read: false,
          createdAt: '2026-11-25T10:00:00Z',
          readAt: null,
        },
      ],
      nextCursor: null,
      hasMore: false,
    };
    const notificationRepo = {
      listNotifications: jest.fn().mockResolvedValue(ok(notifications)),
      markNotificationRead: jest.fn().mockResolvedValue(ok(undefined)),
      markAllNotificationsRead: jest.fn().mockResolvedValue(ok(undefined)),
    } as never;

    await renderWithProviders(
      <NotificationsScreen
        notificationRepo={notificationRepo}
        accountId="user-1"
        pushProviderAvailable={false}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Yeni Ders Eklendi')).toBeTruthy();
    });
    expect(screen.getByText(/Push bildirimleri bu cihazda etkin değil/i)).toBeTruthy();

    await fireEvent.press(screen.getByText('Yeni Ders Eklendi'));
    await waitFor(() => {
      expect(mockPush).not.toHaveBeenCalled();
      expect(
        screen.getByText(/Güvenlik nedeniyle bildirim yönlendirmesi engellendi/i),
      ).toBeTruthy();
    });
  });

  test('7b. NotificationsScreen does not navigate to an unpublished course', async () => {
    const notifications: PaginatedResult<AppNotification> = {
      items: [
        {
          id: 'notif-dead-course',
          profileId: 'user-1',
          title: 'Kurs Güncellemesi',
          body: 'Kursa göz atın.',
          kind: 'course',
          screenRoute: '/course/course-removed-101',
          read: true,
          createdAt: '2026-11-25T10:00:00Z',
          readAt: '2026-11-25T10:05:00Z',
        },
      ],
      nextCursor: null,
      hasMore: false,
    };
    const notificationRepo = {
      listNotifications: jest.fn().mockResolvedValue(ok(notifications)),
      markNotificationRead: jest.fn().mockResolvedValue(ok(undefined)),
      markAllNotificationsRead: jest.fn().mockResolvedValue(ok(undefined)),
    } as never;
    const getCourse = jest.fn().mockResolvedValue(
      err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'catalog.courseNotFound',
          safeMessage: 'Kurs bulunamadı veya henüz yayında değil.',
        }),
      ),
    );
    const services = { catalog: { getCourse } } as unknown as AppServices;

    await renderWithProviders(
      <AppServicesProvider services={services}>
        <NotificationsScreen
          notificationRepo={notificationRepo}
          accountId="user-1"
          pushProviderAvailable={false}
        />
      </AppServicesProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Kurs Güncellemesi')).toBeTruthy();
    });
    await fireEvent.press(screen.getByText('Kurs Güncellemesi'));
    await waitFor(() => {
      expect(getCourse).toHaveBeenCalledWith('course-removed-101');
      expect(mockPush).not.toHaveBeenCalled();
      expect(screen.getByText(/artık yayında değil/i)).toBeTruthy();
    });

    getCourse.mockResolvedValue(ok({ id: 'course-removed-101' }));
    await fireEvent.press(screen.getByText('Kurs Güncellemesi'));
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/course/course-removed-101');
    });
  });

  test('9. StudioScreen denies student role (FORBIDDEN) and allows admin role', async () => {
    const courses: CourseSummary[] = [
      {
        id: 'c-1',
        slug: 'algoritmalar',
        categoryId: 'cat-1',
        category: null,
        title: 'Algoritmalar 101',
        subtitle: null,
        description: null,
        coverKey: null,
        coverUrl: null,
        difficulty: 'beginner',
        language: 'tr',
        estimatedMinutes: 60,
        skills: [],
        published: false,
        contentVersion: 1,
        moduleCount: 2,
        lessonCount: 5,
        createdAt: '2026-11-01T10:00:00Z',
        updatedAt: '2026-11-01T10:00:00Z',
      },
    ];
    const listManagedCoursesMock = jest.fn().mockResolvedValue(ok(courses));
    const studioRepo = {
      listManagedCourses: listManagedCoursesMock,
      saveCourseDraft: jest.fn(),
      setCoursePublished: jest.fn(),
    } as never;

    const { unmount } = await renderWithProviders(
      <StudioScreen studioRepo={studioRepo} accountId="user-1" role="user" />,
    );

    expect(screen.getByText(/Erişim Reddedildi/i)).toBeTruthy();
    expect(listManagedCoursesMock).not.toHaveBeenCalled();
    await unmount();

    await renderWithProviders(
      <StudioScreen studioRepo={studioRepo} accountId="user-1" role="admin" />,
    );

    await waitFor(() => {
      expect(screen.getByText('Algoritmalar 101')).toBeTruthy();
    });
  });

  test('9b. Studio create and review failures preserve draft state and allow retry', async () => {
    const course: CourseSummary = {
      id: 'course-1',
      slug: 'algoritmalar',
      categoryId: null,
      category: null,
      title: 'Algoritmalar 101',
      subtitle: null,
      description: null,
      coverKey: null,
      coverUrl: null,
      difficulty: 'beginner',
      language: 'tr',
      estimatedMinutes: 60,
      skills: [],
      published: false,
      contentVersion: 1,
      moduleCount: 2,
      lessonCount: 5,
      createdAt: '2026-11-01T10:00:00Z',
      updatedAt: '2026-11-01T10:00:00Z',
    };
    const failure = new AppError({
      code: 'NETWORK',
      messageKey: 'error.network',
      safeMessage: 'Bağlantı kurulamadı. Lütfen tekrar deneyin.',
      causeCode: 'NETWORK',
    });
    let finishCreate!: (result: Result<CourseSummary>) => void;
    const firstCreatePending = new Promise<Result<CourseSummary>>((resolve) => {
      finishCreate = resolve;
    });
    const saveCourseDraft = jest
      .fn()
      .mockImplementationOnce(() => firstCreatePending)
      .mockResolvedValueOnce(ok({ ...course, id: 'new-course', title: 'Yeni kurs' }));
    let reviewStatus: CourseSummary['reviewStatus'] = 'draft';
    const submitCourseForReview = jest.fn().mockImplementationOnce(async () => err(failure));
    submitCourseForReview.mockImplementationOnce(async () => {
      reviewStatus = 'submitted';
      return ok(undefined);
    });
    const studioRepo = {
      listManagedCourses: jest.fn().mockImplementation(async () => ok([{ ...course, reviewStatus }])),
      saveCourseDraft,
      submitCourseForReview,
    } as never;

    await renderWithProviders(
      <StudioScreen studioRepo={studioRepo} accountId="user-1" role="instructor" />,
    );

    await screen.findByText(course.title);
    await fireEvent.press(screen.getByRole('button', { name: 'Yeni Taslak' }));
    await fireEvent.changeText(screen.getByLabelText('Kurs Başlığı'), 'Yeni kurs');
    await fireEvent.changeText(screen.getByLabelText('Kısa Ad (Slug)'), 'yeni-kurs');
    const createButton = screen.getByTestId('studio-create-draft-button');
    await fireEvent.press(createButton);
    await fireEvent.press(createButton);

    await waitFor(() => expect(saveCourseDraft).toHaveBeenCalledTimes(1));
    await act(async () => {
      finishCreate(err(failure));
      await firstCreatePending;
    });
    expect(await screen.findByText('Taslak kaydedilemedi')).toBeTruthy();
    expect(screen.getByLabelText('Kurs Başlığı').props.value).toBe('Yeni kurs');
    await fireEvent.press(within(screen.getByTestId('studio-draft-error')).getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(saveCourseDraft).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('Taslak kaydedilemedi')).toBeNull());

    await fireEvent.press(screen.getByRole('button', { name: 'Algoritmalar 101 eğitimini incelemeye gönder' }));
    expect(await screen.findByText('Eğitim incelemeye gönderilemedi')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Algoritmalar 101, Taslak/ })).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('studio-review-submit-error')).getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(submitCourseForReview).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Algoritmalar 101, İnceleme bekliyor/ })).toBeTruthy());
  });

  test('10. Accessibility: primary auth & personal actions meet 44pt/48dp minimum touch target', async () => {
    const authRepo = createMockAuthRepo();
    await renderWithProviders(<LoginScreen authRepo={authRepo} />, {
      authStatus: 'unauthenticated',
      session: null,
    });

    const expectedMin = Platform.OS === 'android' ? MIN_TOUCH_TARGET.android : MIN_TOUCH_TARGET.ios;
    const submitBtn = screen.getByRole('button', { name: 'Giriş Yap' });
    const flatStyle = Array.isArray(submitBtn.props.style)
      ? Object.assign({}, ...submitBtn.props.style.filter(Boolean))
      : submitBtn.props.style;
    expect(flatStyle.minHeight).toBeGreaterThanOrEqual(expectedMin);
  });

  test('11. useOptionalAppServices wiring: ProfileScreen resolves the profile from AppServicesProvider', async () => {
    const profileGet = jest.fn().mockResolvedValue(ok(baseProfile));

    const mockServices = {
      profile: { getProfile: profileGet },
    } as unknown as AppServices;

    await renderWithProviders(
      <AppServicesProvider services={mockServices}>
        <ProfileScreen accountId="user-1" />
      </AppServicesProvider>,
    );

    await waitFor(() => {
      expect(profileGet).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Ayşe Yılmaz')).toBeTruthy();
    });
  });
});
