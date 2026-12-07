import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ok } from '@/contracts/errors';
import type { AuthSession, CourseSummary } from '@/contracts/models';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AppServicesProvider } from '@/providers/AppServicesProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import type { AppServices } from '@/services/integration';
import { StudioScreen } from '@/features/studio/ui/StudioScreen';
import { StudioManageScreen } from '@/features/studio/ui/StudioManageScreen';
import { StudioCourseScreen } from '@/features/studio/ui/StudioCourseScreen';
import { StudioSupportScreen } from '@/features/studio/ui/StudioSupportScreen';

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: mockBack,
  }),
}));

jest.mock('@/services/device/deviceCapabilities', () => ({
  hasHaptics: () => false,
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

async function renderStudio(
  ui: React.ReactElement,
  options?: { session?: AuthSession | null; services?: AppServices },
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  activeQueryClients.push(queryClient);

  const tree = options?.services ? (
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
        <AuthGateProvider
          initialStatus={options?.session === null ? 'unauthenticated' : 'authenticated'}
          initialSession={options?.session === undefined ? adminSession : options.session}
        >
          <QueryClientProvider client={queryClient}>{tree}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

jest.setTimeout(15000);

describe('V15 Admin Studio UI Remediation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    while (activeQueryClients.length > 0) {
      activeQueryClients.pop()?.clear();
    }
  });

  test('StudioSupportScreen (VQA-004): uses compact horizontal status tabs + filter BottomSheet and confirms closing tickets', async () => {
    mockListAllSupportRequests.mockResolvedValue([
      {
        id: 'ticket-11111111',
        userId: 'student-1',
        subject: 'Video açılmıyor',
        description: 'Ders 3 içindeki video oynatılamıyor.',
        category: 'technical',
        status: 'open',
        adminResponse: null,
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'ticket-22222222',
        userId: 'student-2',
        subject: 'Hesap e-posta güncelleme',
        description: 'Yeni öğrenci e-postama geçmek istiyorum.',
        category: 'account',
        status: 'answered',
        adminResponse: 'Ayarlar > E-posta bölümünden güncelleyebilirsiniz.',
        createdAt: '2026-12-02T12:30:00Z',
        updatedAt: '2026-12-02T12:35:00Z',
      },
    ]);
    mockListSupportStudentNames.mockResolvedValue({
      'student-1': 'Ayşe Kaya',
      'student-2': 'Mehmet Demir',
    });
    mockUpdateSupportRequest.mockResolvedValue(undefined);

    await renderStudio(<StudioSupportScreen />);

    expect(await screen.findByTestId('admin-support-request-ticket-11111111')).toBeTruthy();
    expect(screen.getByTestId('admin-support-status-tabs')).toBeTruthy();
    expect(screen.getByTestId('admin-support-filter-trigger')).toBeTruthy();

    // Filter by status tab
    await fireEvent.press(screen.getByTestId('support-status-open'));
    expect(screen.getByTestId('admin-support-request-ticket-11111111')).toBeTruthy();
    expect(screen.queryByTestId('admin-support-request-ticket-22222222')).toBeNull();

    // Reset to all and open Filter BottomSheet for category filtering
    await fireEvent.press(screen.getByTestId('support-status-all'));
    await fireEvent.press(screen.getByTestId('admin-support-filter-trigger'));
    await fireEvent.press(screen.getByTestId('admin-support-category-account'));
    await fireEvent.press(screen.getByRole('button', { name: 'Sonuçları Gör (1)' }));
    expect(screen.getByTestId('admin-support-active-category')).toBeTruthy();
    expect(screen.queryByTestId('admin-support-request-ticket-11111111')).toBeNull();
    expect(screen.getByTestId('admin-support-request-ticket-22222222')).toBeTruthy();

    // Clear active category chip and test close confirmation dialog
    await fireEvent.press(screen.getByTestId('admin-support-active-category'));
    const openButtons = screen.getAllByRole('button', { name: 'İncele ve Yanıtla' });
    await fireEvent.press(openButtons[0]!);
    await fireEvent.press(screen.getByRole('button', { name: 'Talebi kapat' }));

    // Must show confirmation dialog before calling updateSupportRequest
    expect(mockUpdateSupportRequest).not.toHaveBeenCalled();
    expect(screen.getByText(/talebi kapatılacak/i)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Talebi Kapat' }));
    await waitFor(() => {
      expect(mockUpdateSupportRequest).toHaveBeenCalledWith(
        'ticket-22222222',
        expect.objectContaining({ status: 'closed' }),
      );
    });
  });

  test('StudioManageScreen (VQA-013): renders compact horizontal tabs, preserves privacy testIDs, and confirms publish/dismiss dialogs', async () => {
    const createAnnouncement = jest.fn().mockResolvedValue(
      ok({
        id: 'ann-1',
        title: 'Bakım Duyurusu',
        body: 'Planlı bakım saat 02:00.',
        audience: 'all',
        published: true,
        publishAt: '2026-12-06T00:00:00Z',
        createdAt: '2026-12-06T00:00:00Z',
      }),
    );
    const updateReport = jest.fn().mockResolvedValue(ok(undefined));
    const studioRepo = {
      listStudents: jest.fn().mockResolvedValue(
        ok([
          {
            id: 'stu-1',
            displayName: 'Zeynep Arslan',
            email: 'zeynep@beun.edu.tr',
            role: 'user',
            enrollments: 2,
            completedLessons: 14,
            createdAt: '2026-11-01T10:00:00Z',
          },
        ]),
      ),
      listAnnouncements: jest.fn().mockResolvedValue(ok([])),
      createAnnouncement,
      listReports: jest.fn().mockResolvedValue(
        ok([
          {
            id: 'rep-1',
            category: 'Yazım hatası',
            status: 'open',
            message: 'Ders 2 başlığında yazım hatası var.',
            reporterName: 'Ali',
            createdAt: '2026-12-05T09:00:00Z',
          },
        ]),
      ),
      updateReport,
    } as unknown as StudioAdminRepository;

    await renderStudio(<StudioManageScreen />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });

    expect(screen.getByTestId('studio-manage-tabs')).toBeTruthy();
    expect(await screen.findByTestId('studio-student-name-stu-1')).toBeTruthy();
    expect(screen.getByTestId('studio-student-email-stu-1')).toBeTruthy();

    // Switch to Announcements tab and verify publish Dialog confirmation
    await fireEvent.press(screen.getByTestId('studio-tab-announcements'));
    await fireEvent.changeText(screen.getByLabelText('Başlık'), 'Bakım Duyurusu');
    await fireEvent.changeText(screen.getByLabelText('Duyuru metni'), 'Planlı bakım saat 02:00.');
    await fireEvent.press(screen.getByTestId('studio-announcement-publish'));
    expect(createAnnouncement).not.toHaveBeenCalled();
    expect(screen.getByText('Duyuruyu Yayınla')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Yayınla' }));
    await waitFor(() => {
      expect(createAnnouncement).toHaveBeenCalledTimes(1);
    });

    // Switch to Reports tab and verify dismiss Dialog confirmation
    await fireEvent.press(screen.getByTestId('studio-tab-reports'));
    expect(await screen.findByText('Yazım hatası')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Yok Say' }));
    expect(updateReport).not.toHaveBeenCalled();
    expect(screen.getByText('Bildirimi Yok Say')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Yok Say' }).at(-1)!);
    await waitFor(() => {
      expect(updateReport).toHaveBeenCalledWith('rep-1', 'dismissed');
    });
  });

  test('StudioScreen (VQA-015): groups all 13 metrics into structured hero + 3 balanced 4-tile KPI cards and blocks student role', async () => {
    const course: CourseSummary = {
      id: 'course-1',
      slug: 'linux-sistem-yonetimi',
      categoryId: 'cat-1',
      category: null,
      title: 'Linux ve Sistem Yönetimi',
      subtitle: null,
      description: null,
      coverKey: null,
      coverUrl: null,
      difficulty: 'beginner',
      language: 'tr',
      estimatedMinutes: 320,
      skills: [],
      published: true,
      contentVersion: 2,
      moduleCount: 5,
      lessonCount: 15,
      createdAt: '2026-11-01T10:00:00Z',
      updatedAt: '2026-11-10T10:00:00Z',
    };
    const getAnalytics = jest.fn().mockResolvedValue(
      ok({
        courses: 3,
        publishedCourses: 3,
        modules: 15,
        lessons: 45,
        quizzes: 15,
        questions: 75,
        enrollments: 5,
        completedLessons: 45,
        quizAttempts: 17,
        finalAttempts: 14,
        supportRequests: 11,
        courseLikes: 4,
        bookmarks: 2,
        unreadNotifications: 1,
      }),
    );
    const studioRepo = {
      listManagedCourses: jest.fn().mockResolvedValue(ok([course])),
      getAnalytics,
      listCategories: jest.fn().mockResolvedValue(ok([])),
      saveCourseDraft: jest.fn(),
      setCoursePublished: jest.fn(),
    } as unknown as StudioAdminRepository;

    // Student role must be strictly forbidden without invoking admin RPCs
    const { unmount } = await renderStudio(
      <StudioScreen studioRepo={studioRepo} accountId="student-1" role="user" />,
    );
    expect(screen.getByTestId('studio-forbidden-screen')).toBeTruthy();
    expect(getAnalytics).not.toHaveBeenCalled();
    await unmount();

    // Admin role renders structured Hero + 3 balanced KPI cards
    await renderStudio(<StudioScreen studioRepo={studioRepo} accountId="admin-1" role="admin" />);
    expect(await screen.findByText('3/3 yayında')).toBeTruthy();
    expect(screen.getByText('Yayın Özeti')).toBeTruthy();
    expect(screen.getByText('İçerik')).toBeTruthy();
    expect(screen.getByText('Öğrenim ve Değerlendirme')).toBeTruthy();
    expect(screen.getByText('Etkileşim ve Destek')).toBeTruthy();
    expect(screen.getByText('Linux ve Sistem Yönetimi')).toBeTruthy();
  });

  test('StudioCourseScreen (VQA-014): fixes clipped Açıklama textarea, removes duplicate policy heading, and guards publishing via Dialog', async () => {
    const setCoursePublished = jest.fn().mockResolvedValue(ok(undefined));
    const studioRepo = {
      getCourse: jest.fn().mockResolvedValue(
        ok({
          course: {
            id: 'course-linux',
            title: 'Linux ve Sistem Yönetimi',
            slug: 'linux-sistem-yonetimi',
            subtitle: 'Uygulamalı Linux',
            description: 'Uzun kurs açıklaması metni.',
            published: false,
            contentVersion: 1,
          },
          policy: {
            requiresProjects: false,
            requiresFinal: true,
            minQuizPercent: 75,
          },
          modules: [],
        }),
      ),
      listVersions: jest.fn().mockResolvedValue(ok([])),
      listCourseFinals: jest.fn().mockResolvedValue(ok([])),
      setCoursePublished,
    } as unknown as StudioAdminRepository;

    await renderStudio(<StudioCourseScreen courseId="course-linux" />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });

    const descInput = await screen.findByTestId('studio-course-description');
    expect(descInput.props.multiline).toBe(true);
    expect(descInput.props.textAlignVertical).toBe('top');
    expect(descInput.props.numberOfLines).toBeGreaterThanOrEqual(8);

    // Must render Tamamlanma Politikası ONCE and zero misspelled "Tamamlama politikası"
    expect(screen.queryByText('Tamamlama politikası')).toBeNull();
    expect(screen.getAllByText('Tamamlanma Politikası')).toHaveLength(1);

    // Publish button opens publish gate confirmation Dialog
    await fireEvent.press(screen.getByRole('button', { name: 'Yayınla' }));
    expect(setCoursePublished).not.toHaveBeenCalled();
    expect(screen.getByText('Kursu Yayınla')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Yayınla' }).at(-1)!);
    await waitFor(() => {
      expect(setCoursePublished).toHaveBeenCalledWith('course-linux', true);
    });
  });
});
