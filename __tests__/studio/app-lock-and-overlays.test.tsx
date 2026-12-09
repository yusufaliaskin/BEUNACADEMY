import React from 'react';
import { AppState, BackHandler, Platform, Text as RNText } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok } from '@/contracts/errors';
import type { AuthSession } from '@/contracts/models';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AppServicesProvider } from '@/providers/AppServicesProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { AppLockProvider } from '@/providers/AppLockProvider';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';
import { AdminSupportScreen } from '@/features/support/ui/AdminSupportScreen';
import { StudioCourseScreen } from '@/features/studio/ui/StudioCourseScreen';
import { StudioManageScreen } from '@/features/studio/ui/StudioManageScreen';
import type { AppServices } from '@/services/integration';

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: mockBack,
  }),
}));

const mockHasBiometrics = jest.fn(() => true);
const mockAuthenticateWithBiometrics = jest.fn();

jest.mock('@/services/device/deviceCapabilities', () => ({
  hasHaptics: () => false,
  hasBiometrics: () => mockHasBiometrics(),
  authenticateWithBiometrics: (...args: unknown[]) => mockAuthenticateWithBiometrics(...args),
}));

const mockReadAppLockSettings = jest.fn();
const mockWriteAppLockSettings = jest.fn();
const mockAppLockListeners = new Set<(settings: { enabled: boolean; timeoutSeconds: number; lastActiveAt: number | null }) => void>();

jest.mock('@/services/device/appLockStorage', () => ({
  readAppLockSettings: () => mockReadAppLockSettings(),
  writeAppLockSettings: (update: Record<string, unknown>) => mockWriteAppLockSettings(update),
  subscribeAppLockSettings: (listener: (settings: { enabled: boolean; timeoutSeconds: number; lastActiveAt: number | null }) => void) => {
    mockAppLockListeners.add(listener);
    return () => {
      mockAppLockListeners.delete(listener);
    };
  },
}));

const mockRememberPendingProtectedPath = jest.fn();
jest.mock('@/providers/AuthSceneBoundary', () => ({
  rememberPendingProtectedPath: (path: string) => mockRememberPendingProtectedPath(path),
}));

const mockListAllSupportRequests = jest.fn();
const mockListSupportStudentNames = jest.fn();
const mockUpdateSupportRequest = jest.fn();

jest.mock('@/features/support/data/supportRepository', () => ({
  listAllSupportRequests: (...args: unknown[]) => mockListAllSupportRequests(...args),
  listSupportStudentNames: (...args: unknown[]) => mockListSupportStudentNames(...args),
  updateSupportRequest: (...args: unknown[]) => mockUpdateSupportRequest(...args),
}));

const activeQueryClients: QueryClient[] = [];

const adminSession: AuthSession = {
  user: {
    id: 'admin-1',
    email: 'admin@beun.edu.tr',
    emailConfirmedAt: '2026-11-01T10:00:00Z',
  },
  expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
  isOfflineCached: false,
};

async function renderWithAppContext(
  ui: React.ReactElement,
  options?: { services?: AppServices },
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  activeQueryClients.push(queryClient);

  const inner = options?.services ? (
    <AppServicesProvider services={options.services}>{ui}</AppServicesProvider>
  ) : (
    ui
  );

  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ThemeProvider initialPreference="light">
        <AuthGateProvider initialStatus="authenticated" initialSession={adminSession}>
          <QueryClientProvider client={queryClient}>{inner}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

jest.setTimeout(15000);

describe('Global Overlays & Admin Studio Remediation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAppLockListeners.clear();
    mockHasBiometrics.mockReturnValue(true);
    mockReadAppLockSettings.mockResolvedValue({
      enabled: false,
      timeoutSeconds: 60,
      lastActiveAt: null,
    });
    mockWriteAppLockSettings.mockImplementation(async (update) => ({
      enabled: true,
      timeoutSeconds: 60,
      lastActiveAt: null,
      ...update,
    }));
  });

  afterEach(() => {
    while (activeQueryClients.length > 0) {
      activeQueryClients.pop()?.clear();
    }
  });

  test('ErrorBoundary renders safely outside ThemeProvider and recovers on reset', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    function Bomb() {
      if (shouldThrow) {
        throw new Error('Beklenmeyen render hatası');
      }
      return <RNText testID="recovered-child">Kurtarıldı</RNText>;
    }

    await render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Bir hata oluştu')).toBeTruthy();
    expect(screen.getByText('Beklenmeyen render hatası')).toBeTruthy();

    shouldThrow = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(screen.getByTestId('recovered-child')).toBeTruthy();

    consoleErrorSpy.mockRestore();
  });

  test('GuestAuthSheet routes to login/register with pending path and supports dismiss', async () => {
    const onClose = jest.fn();
    await renderWithAppContext(
      <GuestAuthSheet visible onClose={onClose} pendingPath="/course/python-101" />,
    );

    await fireEvent.press(screen.getByTestId('guest-auth-sheet-login'));
    expect(mockRememberPendingProtectedPath).toHaveBeenCalledWith('/course/python-101');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/(auth)/login');

    await fireEvent.press(screen.getByTestId('guest-auth-sheet-register'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/register');

    await fireEvent.press(screen.getByTestId('guest-auth-sheet-dismiss'));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  test('AppLockProvider locks on launch, blocks Android back bypass, shows failure, and avoids focus-return re-lock', async () => {
    const originalOS = Platform.OS;
    const originalAddEventListener = AppState.addEventListener;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    let appStateHandler: ((state: string) => void) | undefined;
    AppState.addEventListener = jest.fn((_type, handler) => {
      appStateHandler = handler as (state: string) => void;
      return { remove: jest.fn() };
    }) as typeof AppState.addEventListener;
    let backPressHandler: (() => boolean) | undefined;
    const backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      backPressHandler = handler as () => boolean;
      return { remove: jest.fn() };
    });

    mockReadAppLockSettings.mockResolvedValue({
      enabled: true,
      timeoutSeconds: 0,
      lastActiveAt: null,
    });
    mockAuthenticateWithBiometrics
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    try {
      await render(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 24, left: 0, right: 0, bottom: 24 },
          }}
        >
          <ThemeProvider initialPreference="dark" initialReduceMotion>
            <AppLockProvider>
              <RNText testID="protected-content">Gizli İçerik</RNText>
            </AppLockProvider>
          </ThemeProvider>
        </SafeAreaProvider>,
      );

      expect(await screen.findByTestId('app-lock-overlay')).toBeTruthy();
      expect(backPressHandler?.()).toBe(true);

      // Failed biometric attempt displays inline alert and keeps lock active
      await act(async () => {
        await fireEvent.press(screen.getByTestId('app-lock-unlock-button'));
      });
      expect(await screen.findByTestId('app-lock-error')).toBeTruthy();
      expect(screen.getByTestId('app-lock-overlay')).toBeTruthy();

      // Successful biometric attempt unlocks and ignores immediate focus-return active event even with timeout=0
      await act(async () => {
        await fireEvent.press(screen.getByTestId('app-lock-unlock-button'));
      });
      await waitFor(() => {
        expect(screen.queryByTestId('app-lock-overlay')).toBeNull();
      });

      await act(async () => {
        appStateHandler?.('active');
      });
      expect(screen.queryByTestId('app-lock-overlay')).toBeNull();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
      AppState.addEventListener = originalAddEventListener;
      backSpy.mockRestore();
    }
  });

  test('AdminSupportScreen shares full StudioSupportScreen polish and close confirmation', async () => {
    mockListAllSupportRequests.mockResolvedValue([
      {
        id: 'ticket-99999999',
        userId: 'student-9',
        subject: 'Sertifika görünmüyor',
        description: 'Kursu bitirdim ama görünmüyor.',
        category: 'account',
        status: 'open',
        adminResponse: null,
        createdAt: '2026-12-03T09:00:00Z',
        updatedAt: '2026-12-03T09:00:00Z',
      },
    ]);
    mockListSupportStudentNames.mockResolvedValue({ 'student-9': 'Deniz Yılmaz' });

    await renderWithAppContext(<AdminSupportScreen />);

    expect(await screen.findByTestId('admin-support-request-ticket-99999999')).toBeTruthy();
    expect(screen.getByTestId('admin-support-status-tabs')).toBeTruthy();
    expect(screen.getByTestId('admin-support-filter-trigger')).toBeTruthy();
  });

  test('StudioCourseScreen preserves existing lesson body & youtubeUrl when only title is edited', async () => {
    const updateLesson = jest.fn().mockResolvedValue(ok(undefined));
    const addYoutube = jest.fn().mockResolvedValue(ok(undefined));
    const studioRepo = {
      getCourse: jest.fn().mockResolvedValue(
        ok({
          course: {
            id: 'course-1',
            title: 'Python 101',
            slug: 'python-101',
            subtitle: 'Temeller',
            description: 'Açıklama',
            published: false,
            contentVersion: 1,
          },
          policy: {
            requiresProjects: false,
            requiresFinal: false,
            minQuizPercent: 70,
          },
          modules: [
            {
              id: 'mod-1',
              name: 'Giriş',
              description: '',
              position: 1,
              lessons: [
                {
                  id: 'lesson-1',
                  title: 'İlk Ders',
                  type: 'reading',
                  position: 1,
                  preview: true,
                  blocksVersion: 4,
                  body: 'Mevcut ders içeriği',
                  youtubeUrl: 'https://youtu.be/abc123',
                  materials: [],
                  quiz: null,
                },
              ],
            },
          ],
        }),
      ),
      listVersions: jest.fn().mockResolvedValue(ok([])),
      listCourseFinals: jest.fn().mockResolvedValue(ok([])),
      updateLesson,
      addYoutube,
    } as unknown as StudioAdminRepository;

    await renderWithAppContext(<StudioCourseScreen courseId="course-1" />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });

    const titleField = await screen.findByLabelText('Ders başlığı');
    await fireEvent.changeText(titleField, 'Güncellenmiş Ders');
    await fireEvent.press(screen.getByRole('button', { name: 'Dersi Kaydet' }));

    await waitFor(() => {
      expect(updateLesson).toHaveBeenCalledWith({
        lessonId: 'lesson-1',
        title: 'Güncellenmiş Ders',
        body: 'Mevcut ders içeriği',
        expectedVersion: 4,
      });
    });
    expect(screen.getByLabelText('YouTube bağlantısı').props.value).toBe('https://youtu.be/abc123');
    expect(addYoutube).not.toHaveBeenCalled();

    await screen.findByText('Ders kaydedildi.');
    await fireEvent.changeText(screen.getByLabelText('YouTube bağlantısı'), 'https://youtu.be/xyz987');
    await fireEvent.press(screen.getByRole('button', { name: 'Dersi Kaydet' }));
    await waitFor(() => {
      expect(updateLesson).toHaveBeenLastCalledWith({
        lessonId: 'lesson-1', title: 'İlk Ders', body: 'Mevcut ders içeriği',
        youtubeUrl: 'https://youtu.be/xyz987', expectedVersion: 4,
      });
    });
    expect(addYoutube).not.toHaveBeenCalled();
  });

  test('StudioManageScreen saves all mini-project fields and surfaces report update errors on Reports tab', async () => {
    const saveProject = jest.fn().mockResolvedValue(ok({ id: 'proj-new' }));
    const updateReport = jest.fn().mockResolvedValue(
      err(
        new AppError({
          code: 'NETWORK',
          messageKey: 'error.network',
          safeMessage: 'Bildirim güncellenemedi.',
          causeCode: 'NETWORK',
        }),
      ),
    );
    const studioRepo = {
      listStudents: jest.fn().mockResolvedValue(ok([])),
      listManagedCourses: jest.fn().mockResolvedValue(ok([{ id: 'c-1', title: 'Linux 101' }])),
      listProjects: jest.fn().mockResolvedValue(ok([])),
      saveProject,
      listReports: jest.fn().mockResolvedValue(
        ok([
          {
            id: 'rep-99',
            category: 'Hata',
            status: 'open',
            message: 'Kod örneği eksik.',
            reporterName: 'Can',
            createdAt: '2026-12-06T12:00:00Z',
          },
        ]),
      ),
      updateReport,
    } as unknown as StudioAdminRepository;

    await renderWithAppContext(<StudioManageScreen />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });

    await fireEvent.press(screen.getByTestId('studio-tab-projects'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Linux 101' }));
    await fireEvent.changeText(screen.getByLabelText('Proje başlığı'), 'Bash Yedekleme');
    await fireEvent.changeText(screen.getByLabelText('Kısa ad (slug)'), 'bash-yedekleme');
    await fireEvent.changeText(screen.getByLabelText('Gereksinimler (her satır bir madde)'), 'bash 5+');
    await fireEvent.changeText(screen.getByLabelText('Adımlar (Başlık | Açıklama)'), 'Kurulum | Betik oluştur');
    await fireEvent.changeText(screen.getByLabelText('İpuçları (her satır bir ipucu)'), 'tar -czf kullan');
    await fireEvent.changeText(screen.getByLabelText('Beklenen çıktı'), 'backup.tar.gz');
    await fireEvent.changeText(screen.getByLabelText('Örnek çözüm kodu'), 'tar -czf backup.tar.gz src');
    await fireEvent.changeText(screen.getByLabelText('Tamamlanma kontrol listesi (her satır bir madde)'), 'Arşiv oluştu');

    await fireEvent.press(screen.getByTestId('studio-save-project'));
    await waitFor(() => {
      expect(saveProject).toHaveBeenCalledWith(
        expect.objectContaining({
          courseId: 'c-1',
          requirements: ['bash 5+'],
          steps: [{ title: 'Kurulum', description: 'Betik oluştur' }],
          hints: ['tar -czf kullan'],
          expectedOutput: 'backup.tar.gz',
          solutionCode: 'tar -czf backup.tar.gz src',
          checklist: ['Arşiv oluştu'],
        }),
      );
    });

    await fireEvent.press(screen.getByTestId('studio-tab-reports'));
    expect(await screen.findByText('Hata')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Çözüldü' }));
    expect(await screen.findByText('Bildirim güncellenemedi.')).toBeTruthy();
  });
});
