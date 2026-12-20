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
import { ContentReviewScreen } from '@/features/studio/ui/ContentReviewScreen';
import {
  AdminWorkspaceScreen,
  InstructorContentScreen,
  InstructorStatisticsScreen,
  InstructorWorkspaceScreen,
} from '@/features/studio/ui/StudioWorkspaces';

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

  test('instructor overview links to scoped content, statistics and profile without calling platform analytics', async () => {
    const getAnalytics = jest.fn();
    const studioRepo = {
      listManagedCourses: jest.fn().mockResolvedValue(ok([
        { id: 'draft-1', title: 'Linux Taslağı', published: false, reviewStatus: 'draft' },
        { id: 'published-1', title: 'Python', published: true, reviewStatus: 'published' },
      ])),
      getAnalytics,
    } as unknown as StudioAdminRepository;

    await renderStudio(<InstructorWorkspaceScreen accountId="instructor-1" studioRepo={studioRepo} />);
    expect(await screen.findByText('Linux Taslağı')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kullanıcılar' })).toBeNull();
    expect(getAnalytics).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'İstatistikler' }));
    expect(mockPush).toHaveBeenCalledWith('/studio/statistics');
  });

  test('admin overview links to governance and shows server-side publication totals', async () => {
    const studioRepo = {
      getAnalytics: jest.fn().mockResolvedValue(ok({
        courses: 4, publishedCourses: 3, enrollments: 12, supportRequests: 2,
        modules: 5, lessons: 6, quizzes: 7, questions: 8, completedLessons: 9,
        quizAttempts: 10, finalAttempts: 11, courseLikes: 13, bookmarks: 14, unreadNotifications: 15,
      })),
      listReviewQueue: jest.fn().mockResolvedValue(ok([{ id: 'one', reviewStatus: 'submitted' }])),
    } as unknown as StudioAdminRepository;

    await renderStudio(<AdminWorkspaceScreen accountId="admin-1" studioRepo={studioRepo} />);
    expect(await screen.findByText('12')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'İçerik İncelemesi' }));
    expect(mockPush).toHaveBeenCalledWith('/studio/review');
  });

  test('instructor content board exposes reviewer feedback and opens the matching editor', async () => {
    const studioRepo = {
      listManagedCourses: jest.fn().mockResolvedValue(ok([
        { id: 'draft-1', title: 'Linux Taslağı', published: false, reviewStatus: 'changes_requested', reviewNote: 'Ders hedeflerini ekleyin.' },
      ])),
    } as unknown as StudioAdminRepository;

    await renderStudio(<InstructorContentScreen accountId="instructor-1" studioRepo={studioRepo} />);
    expect(await screen.findByText('Ders hedeflerini ekleyin.')).toBeTruthy();
    expect(screen.getByText('Düzeltme istendi')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Linux Taslağı, Düzeltme istendi' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/studio/[courseId]', params: { courseId: 'draft-1' } });
  });

  test('instructor statistics show the selected course’s aggregated completions', async () => {
    const studioRepo = {
      listManagedCourses: jest.fn().mockResolvedValue(ok([
        { id: 'course-1', title: 'Linux', published: true },
      ])),
      getCourseStats: jest.fn().mockResolvedValue(ok({
        enrollments: 10, completedEnrollments: 7, avgProgressPercent: 76, quizAttempts: 20, lessonCount: 5,
      })),
    } as unknown as StudioAdminRepository;

    await renderStudio(<InstructorStatisticsScreen accountId="instructor-1" studioRepo={studioRepo} />);
    expect(await screen.findByText('Tamamlanma oranı')).toBeTruthy();
    expect(screen.getByText('%70')).toBeTruthy();
    expect(screen.getByText('%76')).toBeTruthy();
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

  test('Platform management keeps account actions in User Management and confirms announcement and report changes', async () => {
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
    const listStudents = jest.fn();
    const studioRepo = {
      listStudents,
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
    expect(screen.queryByTestId('studio-tab-students')).toBeNull();
    expect(listStudents).not.toHaveBeenCalled();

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

  test('StudioScreen blocks student role and shows only course management to an administrator', async () => {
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

    await renderStudio(<StudioScreen studioRepo={studioRepo} accountId="admin-1" role="admin" />);
    expect(await screen.findByText('Linux ve Sistem Yönetimi')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Linux ve Sistem Yönetimi kursunu yayınla' })).toBeNull();
    expect(getAnalytics).not.toHaveBeenCalled();
  });

  test('StudioCourseScreen preserves the multiline editor and confirms submitting the saved draft', async () => {
    const submitCourseForReview = jest.fn().mockResolvedValue(ok(undefined));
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
      submitCourseForReview,
    } as unknown as StudioAdminRepository;

    await renderStudio(<StudioCourseScreen courseId="course-linux" role="instructor" />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });

    const descInput = await screen.findByTestId('studio-course-description');
    expect(descInput.props.multiline).toBe(true);
    expect(descInput.props.textAlignVertical).toBe('top');
    expect(descInput.props.numberOfLines).toBeGreaterThanOrEqual(8);

    // Must render Tamamlanma Politikası ONCE and zero misspelled "Tamamlama politikası"
    expect(screen.queryByText('Tamamlama politikası')).toBeNull();
    expect(screen.getAllByText('Tamamlanma Politikası')).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: 'İncelemeye Gönder' }));
    expect(submitCourseForReview).not.toHaveBeenCalled();
    expect(screen.getByText('Eğitimi İncelemeye Gönder')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Gönder' }));
    await waitFor(() => {
      expect(submitCourseForReview).toHaveBeenCalledWith('course-linux');
    });
  });

  test.each(['', 'abc', '101', '-1', '1.5', '70x'])('rejects invalid policy threshold %p without saving', async (value) => {
    const updateCoursePolicy = jest.fn().mockResolvedValue(ok(undefined));
    const studioRepo = {
      getCourse: jest.fn().mockResolvedValue(ok({
        course: { id: 'policy-course', title: 'Linux', slug: 'linux', published: false, contentVersion: 1 },
        policy: { requiresProjects: false, requiresFinal: false, minQuizPercent: 70 },
        modules: [],
      })),
      listVersions: jest.fn().mockResolvedValue(ok([])),
      listCourseFinals: jest.fn().mockResolvedValue(ok([])),
      updateCoursePolicy,
    } as unknown as StudioAdminRepository;
    await renderStudio(<StudioCourseScreen courseId="policy-course" role="instructor" />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });
    await fireEvent.changeText(await screen.findByLabelText('Minimum sınav yüzdesi'), value);
    await fireEvent.press(screen.getByRole('button', { name: 'Politikayı Kaydet' }));
    expect(updateCoursePolicy).not.toHaveBeenCalled();
    expect(screen.getByText('0 ile 100 arasında bir tam sayı girin.')).toBeTruthy();
  });

  test.each([['0', 0], ['100', 100], [' 70 ', 70]])('saves valid policy threshold %p', async (value, expected) => {
    const updateCoursePolicy = jest.fn().mockResolvedValue(ok(undefined));
    const studioRepo = {
      getCourse: jest.fn().mockResolvedValue(ok({
        course: { id: 'policy-course', title: 'Linux', slug: 'linux', published: false, contentVersion: 1 },
        policy: { requiresProjects: false, requiresFinal: false, minQuizPercent: 70 },
        modules: [],
      })),
      listVersions: jest.fn().mockResolvedValue(ok([])),
      listCourseFinals: jest.fn().mockResolvedValue(ok([])),
      updateCoursePolicy,
    } as unknown as StudioAdminRepository;
    await renderStudio(<StudioCourseScreen courseId="policy-course" role="instructor" />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });
    await fireEvent.changeText(await screen.findByLabelText('Minimum sınav yüzdesi'), value);
    await fireEvent.press(screen.getByRole('button', { name: 'Politikayı Kaydet' }));
    await waitFor(() => expect(updateCoursePolicy).toHaveBeenCalledWith(expect.objectContaining({
      courseId: 'policy-course', minQuizPercent: expected,
    })));
  });

  test('a confirmed archive carries the published revision to the administrator review operation', async () => {
    const reviewCourse = jest.fn().mockResolvedValue(ok(undefined));
    const studioRepo = {
      getCourse: jest.fn().mockResolvedValue(ok({
        course: {
          id: 'published-linux',
          title: 'Linux',
          slug: 'linux',
          subtitle: null,
          description: null,
          contentVersion: 3,
          published: true,
          reviewStatus: 'published',
          reviewRevision: 2,
        },
        policy: { requiresProjects: false, requiresFinal: false, minQuizPercent: 70 },
        modules: [],
      })),
      listVersions: jest.fn().mockResolvedValue(ok([])),
      listCourseFinals: jest.fn().mockResolvedValue(ok([])),
      reviewCourse,
    } as unknown as StudioAdminRepository;

    await renderStudio(<StudioCourseScreen courseId="published-linux" role="admin" />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Arşivle' }));
    expect(reviewCourse).not.toHaveBeenCalled();
    expect(screen.getByText('Eğitimi Arşivle')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Arşivle' }).at(-1)!);
    expect(reviewCourse).toHaveBeenCalledWith({
      courseId: 'published-linux', decision: 'archive', expectedRevision: 2,
    });
  });

  test('course metadata loads current objectives and saves edited objectives and prerequisites', async () => {
    const course = {
      id: 'course-metadata', title: 'Linux', slug: 'linux', subtitle: null, description: null,
      categoryId: null, difficulty: 'beginner', contentVersion: 1, published: false,
    };
    const updateCourse = jest.fn().mockResolvedValue(ok(course));
    const studioRepo = {
      getCourse: jest.fn().mockResolvedValue(ok({
        course,
        outcomes: ['Dosya izinlerini tanımlama'],
        prerequisites: ['Temel terminal bilgisi'],
        policy: { requiresProjects: false, requiresFinal: false, minQuizPercent: 70 },
        modules: [],
      })),
      listVersions: jest.fn().mockResolvedValue(ok([])),
      listCourseFinals: jest.fn().mockResolvedValue(ok([])),
      updateCourse,
      submitCourseForReview: jest.fn(),
    } as unknown as StudioAdminRepository;

    await renderStudio(<StudioCourseScreen courseId={course.id} role="instructor" />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });
    const outcomes = await screen.findByLabelText('Öğrenme Hedefleri');
    expect(outcomes.props.value).toBe('Dosya izinlerini tanımlama');
    await fireEvent.changeText(outcomes, '  Kullanıcıları yönetme\n\n  Erişim ayarlama ');
    await fireEvent.changeText(screen.getByLabelText('Ön Koşullar'), '');
    expect(screen.getByRole('button', { name: 'İncelemeye Gönder' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Değişiklikleri Kaydet' }));
    expect(updateCourse).toHaveBeenCalledWith(expect.objectContaining({
      outcomes: ['Kullanıcıları yönetme', 'Erişim ayarlama'],
      prerequisites: [],
    }));
  });

  test('revision-backed review can open the course and requires an explanation for changes', async () => {
    const reviewCourse = jest.fn().mockResolvedValue(ok(undefined));
    const studioRepo = {
      listReviewQueue: jest.fn().mockResolvedValue(ok([{
        id: 'linux-review', title: 'Linux', slug: 'linux-review', reviewStatus: 'submitted',
        submittedAt: null, reviewNote: null, reviewRevision: 3,
      }])),
      reviewCourse,
    } as unknown as StudioAdminRepository;
    await renderStudio(<ContentReviewScreen repo={studioRepo} />);

    await fireEvent.press(await screen.findByRole('button', { name: 'İncele' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Eğitimi aç' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/studio/[courseId]', params: { courseId: 'linux-review' } });
    expect(screen.getByRole('button', { name: 'Düzeltme iste' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('İnceleme notu'), '  Terminal örneği ekleyin.  ');
    await fireEvent.press(screen.getByRole('button', { name: 'Düzeltme iste' }));
    expect(reviewCourse).toHaveBeenCalledWith({
      courseId: 'linux-review', decision: 'request_changes', expectedRevision: 3, note: 'Terminal örneği ekleyin.',
    });
  });

  test('submitted course opens in read-only preview and renders the selected lesson content', async () => {
    const studioRepo = {
      getCourse: jest.fn().mockResolvedValue(ok({
        course: { id: 'linux-review', title: 'Linux', reviewStatus: 'submitted' },
        policy: { requiresProjects: false, requiresFinal: false, minQuizPercent: 70 },
        modules: [{ id: 'module-1', name: 'Terminal', lessons: [{ id: 'lesson-1', title: 'İlk Komut' }] }],
      })),
      getLessonEditor: jest.fn().mockResolvedValue(ok({
        blocks: [{ id: 'block-1', type: 'paragraph', payload: { text: 'Terminalde pwd çalıştırın.' } }],
      })),
      listVersions: jest.fn().mockResolvedValue(ok([])),
    } as unknown as StudioAdminRepository;
    await renderStudio(<StudioCourseScreen courseId="linux-review" role="admin" />, {
      services: { studio: studioRepo } as unknown as AppServices,
    });

    expect(await screen.findByTestId('studio-course-review-preview')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Değişiklikleri Kaydet' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'İlk Komut' }));
    expect(await screen.findByText('Terminalde pwd çalıştırın.')).toBeTruthy();
  });
});
