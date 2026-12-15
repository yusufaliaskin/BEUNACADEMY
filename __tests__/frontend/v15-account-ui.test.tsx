import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok } from '@/contracts/errors';
import type { AuthSession, UserProfile } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { AuthSceneLayout } from '@/providers/AuthSceneBoundary';
import { SettingsScreen } from '@/features/settings/ui/SettingsScreen';
import { ProfileScreen } from '@/features/profile/ui/ProfileScreen';
import { NotificationsScreen } from '@/features/notifications/ui/NotificationsScreen';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
  usePathname: () => '/session-expired',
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

const activeQueryClients: QueryClient[] = [];

const baseSession: AuthSession = {
  user: {
    id: 'user-1',
    email: 'ogrenci@beun.edu.tr',
    emailConfirmedAt: '2026-11-01T10:00:00Z',
    providers: ['email'],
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

function renderWithProviders(
  ui: React.ReactElement,
  options?: { width?: number; authStatus?: 'authenticated' | 'unauthenticated'; session?: AuthSession | null },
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
        frame: { x: 0, y: 0, width: options?.width ?? 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ThemeProvider initialPreference="light">
        <AuthGateProvider
          initialStatus={options?.authStatus ?? 'authenticated'}
          initialSession={options?.session !== undefined ? options.session : baseSession}
        >
          <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('V15 Auth, Account, Profile & Settings UI remediation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    while (activeQueryClients.length > 0) {
      activeQueryClients.pop()?.clear();
    }
  });

  test('P0 Settings sign-out requires explicit Dialog confirmation before signing out', async () => {
    const signOutMock = jest.fn().mockResolvedValue(ok(undefined));
    const authRepo = {
      getSession: jest.fn().mockResolvedValue(ok(baseSession)),
      onAuthStateChange: jest.fn().mockReturnValue(() => undefined),
      signInWithPassword: jest.fn(),
      signUp: jest.fn(),
      requestPasswordReset: jest.fn(),
      updatePassword: jest.fn(),
      exchangeAuthCode: jest.fn(),
      signOut: signOutMock,
      deleteAccount: jest.fn(),
    } as unknown as AuthRepository;
    const profileRepo = {
      getProfile: jest.fn().mockResolvedValue(ok(baseProfile)),
    } as never;

    await renderWithProviders(
      <SettingsScreen authRepo={authRepo} profileRepo={profileRepo} accountId="user-1" />,
    );

    await fireEvent.press(screen.getByTestId('settings-sign-out-button'));
    expect(signOutMock).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();

    const dialog = screen.getByTestId('settings-sign-out-dialog');
    expect(within(dialog).getByText(/çıkış yapmak istediğinize emin misiniz/i)).toBeTruthy();

    await fireEvent.press(within(dialog).getByRole('button', { name: 'Vazgeç' }));
    expect(signOutMock).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('settings-sign-out-button'));
    const confirmDialog = screen.getByTestId('settings-sign-out-dialog');
    await fireEvent.press(within(confirmDialog).getByRole('button', { name: 'Çıkış Yap' }));

    await waitFor(() => expect(signOutMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(auth)/login'));
  });

  test('P0 Profile renders responsive learning summary, tool tiles, and guards sign-out with Dialog', async () => {
    const profileRepo = {
      getProfile: jest.fn().mockResolvedValue(ok(baseProfile)),
    } as never;

    await renderWithProviders(
      <ProfileScreen profileRepo={profileRepo} accountId="user-1" />,
      { width: 320 },
    );

    await waitFor(() => {
      expect(screen.getByText('Ayşe Yılmaz')).toBeTruthy();
    });

    const summary = screen.getByTestId('profile-learning-summary');
    expect(within(summary).getByText('Kayıtlı kurs')).toBeTruthy();
    expect(within(summary).getByText('Tamamlanan kurs')).toBeTruthy();
    expect(within(summary).getByText('Tamamlanan ders')).toBeTruthy();
    expect(within(summary).getByText('Haftalık dk')).toBeTruthy();

    const tools = screen.getByTestId('profile-learning-tools');
    expect(within(tools).getByText('İstatistikler')).toBeTruthy();
    expect(within(tools).getByText('Çalışma Planı')).toBeTruthy();
    expect(within(tools).getByText('Beğenilenler')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('profile-sign-out-row'));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId('profile-sign-out-dialog')).toBeTruthy();
  });

  test('NotificationsScreen supports filtering between All and Unread notifications', async () => {
    const notificationRepo = {
      listNotifications: jest.fn().mockResolvedValue(
        ok({
          items: [
            {
              id: 'n-unread',
              profileId: 'user-1',
              title: 'Okunmamış Ders Bildirimi',
              body: 'Yeni ders eklendi.',
              kind: 'course',
              screenRoute: null,
              read: false,
              createdAt: '2026-12-01T10:00:00Z',
              readAt: null,
            },
            {
              id: 'n-read',
              profileId: 'user-1',
              title: 'Okunmuş Sistem Bildirimi',
              body: 'Hoş geldiniz.',
              kind: 'system',
              screenRoute: null,
              read: true,
              createdAt: '2026-11-30T10:00:00Z',
              readAt: '2026-11-30T12:00:00Z',
            },
          ],
          nextCursor: null,
          hasMore: false,
        }),
      ),
      markNotificationRead: jest.fn().mockResolvedValue(ok(undefined)),
      markAllNotificationsRead: jest.fn().mockResolvedValue(ok(undefined)),
    } as never;

    await renderWithProviders(
      <NotificationsScreen notificationRepo={notificationRepo} accountId="user-1" />,
    );

    await waitFor(() => {
      expect(screen.getByText('Okunmamış Ders Bildirimi')).toBeTruthy();
      expect(screen.getByText('Okunmuş Sistem Bildirimi')).toBeTruthy();
    });

    await fireEvent.press(screen.getByText('Okunmamış (1)'));
    expect(screen.getByText('Okunmamış Ders Bildirimi')).toBeTruthy();
    expect(screen.queryByText('Okunmuş Sistem Bildirimi')).toBeNull();
  });

  test('AuthSceneLayout allows unauthenticated users to view session-expired route', async () => {
    await renderWithProviders(
      <AuthSceneLayout route={{ name: 'session-expired' }}>
        <ProfileScreen accountId={null} />
      </AuthSceneLayout>,
      { authStatus: 'unauthenticated', session: null },
    );

    expect(screen.queryByTestId('protected-scene-boundary')).toBeNull();
  });

  test('V19-30 SettingsScreen renders loading state instead of Kullanıcı while profile is unresolved', async () => {
    const profileRepo = {
      getProfile: jest.fn(() => new Promise(() => {})),
    } as never;

    await renderWithProviders(
      <SettingsScreen profileRepo={profileRepo} accountId="user-1" />,
    );

    expect(screen.getByTestId('settings-profile-loading')).toBeTruthy();
    expect(screen.queryByText('Kullanıcı')).toBeNull();
  });

  test('V19-30 SettingsScreen renders accessible error and retry when profile query fails', async () => {
    const getProfile = jest
      .fn()
      .mockResolvedValueOnce(
        err(new AppError({ code: 'NETWORK', messageKey: 'net', safeMessage: 'Profil yüklenemedi.', retryable: true })),
      )
      .mockResolvedValueOnce(ok(baseProfile));
    const profileRepo = { getProfile } as never;

    await renderWithProviders(
      <SettingsScreen profileRepo={profileRepo} accountId="user-1" />,
    );

    await waitFor(() => expect(screen.getByText('Profil yüklenemedi.')).toBeTruthy());
    expect(screen.getByText('Profil yüklenemedi.').props.accessibilityRole).toBe('alert');
    expect(screen.queryByText('Kullanıcı')).toBeNull();

    await fireEvent.press(screen.getByTestId('settings-profile-retry'));
    await waitFor(() => expect(screen.getByText('Ayşe Yılmaz')).toBeTruthy());
    expect(getProfile).toHaveBeenCalledTimes(2);
  });
});
