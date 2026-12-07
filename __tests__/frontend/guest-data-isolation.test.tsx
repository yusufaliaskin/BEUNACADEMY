import React from 'react';
import { Pressable, Text as NativeText, type ViewProps } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { ok } from '@/contracts/errors';
import type {
  AppNotification,
  AuthSession,
  BookmarkItem,
  Category,
  CourseProgress,
  CourseSummary,
  PaginatedResult,
  UserPreferences,
  UserProfile,
} from '@/contracts/models';
import type { AssessmentRepository } from '@/contracts/repositories';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import type {
  LearnerCourseEntry,
  SupabaseCatalogRepository,
} from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import type { SupabaseNotificationRepository } from '@/features/notifications/data/supabaseNotificationRepository';
import type { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useLearnerCourses, useLessonDetail } from '@/features/courses/hooks/useCatalog';
import { useBookmarks } from '@/features/bookmarks/hooks/useBookmarks';
import { useNotifications } from '@/features/notifications/hooks/useNotifications';
import { usePreferences, useProfile } from '@/features/profile/hooks/useProfile';
import { useQuiz } from '@/features/assessment/hooks/useAssessment';
import { HomeScreen } from '@/features/home/ui/HomeScreen';
import { MyLearningScreen } from '@/features/library/ui/MyLearningScreen';
import { SavedScreen } from '@/features/library/ui/SavedScreen';
import { NotificationsScreen } from '@/features/notifications/ui/NotificationsScreen';
import { EditProfileScreen } from '@/features/profile/ui/EditProfileScreen';
import { ProfileScreen } from '@/features/profile/ui/ProfileScreen';
import { AuthGateProvider, useAuthGate, type AuthGateStatus } from '@/providers/AuthGateContext';
import { AppServicesProvider } from '@/providers/AppServicesProvider';
import { ThemeProvider } from '@/providers/ThemeProvider';
import type { AppServices } from '@/services/integration';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: mockBack,
    setParams: jest.fn(),
  }),
  useNavigation: () => ({
    addListener: () => () => undefined,
    dispatch: jest.fn(),
  }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('react-native-reanimated', () => {
  const actualView = jest.requireActual<typeof import('react-native')>('react-native').View;
  return {
    __esModule: true,
    default: {
      View: actualView,
      Image: jest.requireActual<typeof import('react-native')>('react-native').Image,
      createAnimatedComponent: (Comp: React.ComponentType<unknown>) => Comp,
    },
    useSharedValue: (initial: number) => ({
      value: initial,
      set(next: number) {
        this.value = next;
      },
    }),
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => false,
    withSpring: (v: number) => v,
    withTiming: (v: number) => v,
    cancelAnimation: jest.fn(),
    interpolate: (_value: number, _input: readonly number[], output: readonly number[]) => output[0] ?? 0,
    runOnJS: <A extends unknown[]>(fn: (...args: A) => unknown) => fn,
    FadeIn: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
    LinearTransition: { duration: () => ({}) },
    Easing: {
      out: (fn: (t: number) => number) => fn,
      in: (fn: (t: number) => number) => fn,
      quad: (t: number) => t,
      cubic: (t: number) => t,
    },
  };
});

jest.mock('react-native-gesture-handler', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const Native = jest.requireActual<typeof import('react-native')>('react-native');
  const createChainableGesture = () => {
    const chain: Record<string, unknown> = {};
    const self = () => chain;
    chain.onBegin = self;
    chain.onStart = self;
    chain.onUpdate = self;
    chain.onEnd = self;
    chain.onFinalize = self;
    chain.enabled = self;
    return chain;
  };
  return {
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    GestureHandlerRootView: ({ children, style }: ViewProps) =>
      ReactActual.createElement(Native.View, { style }, children),
    Gesture: {
      Pan: createChainableGesture,
      Tap: createChainableGesture,
    },
  };
});

const mockGetLearningStats = jest.fn().mockResolvedValue({
  enrolledCourses: 2,
  completedCourses: 0,
  completedLessons: 3,
  totalQuizAttempts: 1,
  passedQuizzes: 1,
});
jest.mock('@/features/learning/data/learningInsightsRepository', () => ({
  getLearningStats: (...args: unknown[]) => mockGetLearningStats(...args),
}));

const mockGetStudyProgress = jest.fn().mockResolvedValue({
  weekMinutes: 45,
  todayMinutes: 15,
  streakDays: 2,
  dailyGoalMinutes: 15,
  weeklyGoalMinutes: 0,
  dailyGoalMet: true,
  weeklyGoalMet: false,
  dailyMinutes: [],
});
jest.mock('@/features/learning/data/studySessionRepository', () => ({
  getStudyProgress: (...args: unknown[]) => mockGetStudyProgress(...args),
}));

const mockListAnnouncements = jest.fn().mockResolvedValue([
  { id: 'ann-1', title: 'Duyuru 1', body: 'Hoş geldiniz', createdAt: '2026-12-01T10:00:00Z' },
]);
jest.mock('@/features/notifications/data/announcementsRepository', () => ({
  listAnnouncements: (...args: unknown[]) => mockListAnnouncements(...args),
}));

const SAMPLE_CATEGORIES: readonly Category[] = [
  {
    id: 'cat-linux',
    slug: 'linux',
    name: 'Linux ve Sistem Yönetimi',
    description: null,
    accent: '#0032A0',
    artworkKey: null,
    position: 1,
  },
];

const SAMPLE_COURSE: CourseSummary = {
  id: 'course-1',
  slug: 'linux-temelleri',
  categoryId: 'cat-linux',
  category: { id: 'cat-linux', slug: 'linux', name: 'Linux ve Sistem Yönetimi', accent: '#0032A0' },
  title: 'Linux ve Sistem Yönetimi',
  subtitle: 'Temel Linux komutları',
  description: null,
  coverKey: null,
  coverUrl: null,
  difficulty: 'beginner',
  language: 'tr',
  estimatedMinutes: 180,
  skills: ['Linux'],
  published: true,
  contentVersion: 1,
  moduleCount: 3,
  lessonCount: 15,
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
};

const ACTIVE_PROGRESS: CourseProgress = {
  id: 'prog-user-a',
  profileId: 'user-a',
  courseId: 'course-1',
  percent: 0,
  completedLessons: 0,
  totalLessons: 15,
  completedModules: 0,
  totalModules: 3,
  lastLessonId: 'lesson-1',
  lastActivityAt: '2026-12-01T10:00:00Z',
  completedAt: null,
};

const COMPLETED_PROGRESS: CourseProgress = {
  ...ACTIVE_PROGRESS,
  percent: 100,
  completedLessons: 15,
  completedModules: 3,
  completedAt: '2026-12-02T10:00:00Z',
};

const USER_A_SESSION: AuthSession = {
  user: {
    id: 'user-a',
    email: 'ayse@beun.edu.tr',
    emailConfirmedAt: '2026-10-01T00:00:00Z',
    createdAt: '2026-10-01T00:00:00Z',
    providers: ['email'],
  },
  expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
  isOfflineCached: false,
};

const USER_A_PROFILE: UserProfile = {
  id: 'user-a',
  displayName: 'Ayşe Yılmaz',
  username: 'ayse',
  avatarId: null,
  avatarUrl: null,
  bio: null,
  role: 'user',
  onboardingCompleted: true,
  onboardingStep: 3,
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
};

function makeRepos(options?: {
  activeEntries?: readonly LearnerCourseEntry[];
  completedEntries?: readonly LearnerCourseEntry[];
  bookmarks?: readonly BookmarkItem[];
  notifications?: readonly AppNotification[];
  profile?: UserProfile;
}) {
  const activeEntries = options?.activeEntries ?? [];
  const completedEntries = options?.completedEntries ?? [];
  const catalogRepo = {
    listCategories: jest.fn().mockResolvedValue(ok(SAMPLE_CATEGORIES)),
    listCourses: jest.fn().mockResolvedValue(
      ok<PaginatedResult<CourseSummary>>({ items: [SAMPLE_COURSE], nextCursor: null, hasMore: false }),
    ),
    getCourse: jest.fn().mockResolvedValue(ok({ course: SAMPLE_COURSE, modules: [] })),
    getLesson: jest.fn().mockResolvedValue(ok({ lesson: { id: 'lesson-1', title: 'Giriş' } })),
    listLearnerCourses: jest.fn().mockImplementation(async (_accountId: string, _cursor: number, completed: boolean) =>
      ok({
        items: completed ? completedEntries : activeEntries,
        nextCursor: null,
        hasMore: false,
      }),
    ),
    resolveLessonCourse: jest.fn().mockResolvedValue(ok('course-1')),
    enroll: jest.fn(),
  } as unknown as SupabaseCatalogRepository;

  const publicCatalogRepo: PublicCatalogRepository = {
    listCategories: jest.fn().mockResolvedValue(ok([{ slug: 'linux', name: 'Linux ve Sistem Yönetimi' }])),
    listCourses: jest.fn().mockResolvedValue(
      ok({
        items: [
          {
            id: SAMPLE_COURSE.id,
            slug: SAMPLE_COURSE.slug,
            title: SAMPLE_COURSE.title,
            subtitle: SAMPLE_COURSE.subtitle,
            description: SAMPLE_COURSE.description,
            coverKey: null,
            coverUrl: null,
            difficulty: 'beginner',
            language: 'tr',
            estimatedMinutes: 180,
            category: { slug: 'linux', name: 'Linux ve Sistem Yönetimi' },
          },
        ],
        nextCursor: null,
        hasMore: false,
      }),
    ),
    getCourse: jest.fn(),
  };

  const bookmarkRepo = {
    listBookmarks: jest.fn().mockResolvedValue(ok(options?.bookmarks ?? [])),
    setBookmark: jest.fn(),
  } as unknown as SupabaseBookmarkRepository;

  const profileRepo = {
    getProfile: jest.fn().mockResolvedValue(ok(options?.profile ?? USER_A_PROFILE)),
    getPreferences: jest.fn().mockResolvedValue(
      ok<UserPreferences>({
        profileId: 'user-a',
        themePreference: 'system',
        language: 'tr',
        timezone: 'Europe/Istanbul',
        dailyGoalMinutes: 15,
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
        updatedAt: '2026-12-01T00:00:00Z',
      }),
    ),
    getSignedAvatarUrl: jest.fn().mockResolvedValue(ok('https://example.com/avatar.png')),
  } as unknown as SupabaseProfileRepository;

  const notificationRepo = {
    listNotifications: jest.fn().mockResolvedValue(
      ok<PaginatedResult<AppNotification>>({
        items: options?.notifications ?? [],
        nextCursor: null,
        hasMore: false,
      }),
    ),
    markNotificationRead: jest.fn().mockResolvedValue(ok(undefined)),
    markAllNotificationsRead: jest.fn().mockResolvedValue(ok(undefined)),
  } as unknown as SupabaseNotificationRepository;

  const assessmentRepo = {
    getQuiz: jest.fn().mockResolvedValue(ok({ quiz: { id: 'q-1', version: 1, title: 'Quiz' }, questions: [] })),
  } as unknown as AssessmentRepository;

  return { catalogRepo, publicCatalogRepo, bookmarkRepo, profileRepo, notificationRepo, assessmentRepo };
}

const activeClients: QueryClient[] = [];

async function renderWithAuth(
  ui: React.ReactElement,
  options?: {
    authStatus?: AuthGateStatus;
    session?: AuthSession | null;
    services?: Partial<AppServices>;
  },
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  activeClients.push(queryClient);

  const tree = (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ThemeProvider initialPreference="light">
        <AuthGateProvider
          initialStatus={options?.authStatus ?? 'unauthenticated'}
          initialSession={options?.session ?? null}
        >
          <QueryClientProvider client={queryClient}>
            {options?.services ? (
              <AppServicesProvider services={options.services as AppServices}>
                {ui}
              </AppServicesProvider>
            ) : (
              ui
            )}
          </QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );

  const result = await render(tree);
  return { ...result, queryClient };
}

describe('Guest Data Isolation & Auth Separation (P0-GUEST & P0-ISOLATION)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    while (activeClients.length > 0) {
      activeClients.pop()?.clear();
    }
  });

  it('Guest Home never renders "Öğrenmeye Devam Et", 0/15 ders progress cards, or notification icon, and fires ZERO personal queries', async () => {
    const repos = makeRepos({
      activeEntries: [{ course: SAMPLE_COURSE, progress: ACTIVE_PROGRESS, lastLessonTitle: 'İlk Ders' }],
      notifications: [
        {
          id: 'n-1',
          profileId: 'user-a',
          title: 'Özel Bildirim',
          body: 'Bildirim içeriği',
          kind: 'course',
          screenRoute: null,
          read: false,
          createdAt: '2026-12-01T00:00:00Z',
          readAt: null,
        },
      ],
    });

    await renderWithAuth(
      <HomeScreen
        catalogRepo={repos.catalogRepo}
        publicCatalogRepo={repos.publicCatalogRepo}
        bookmarkRepo={repos.bookmarkRepo}
        profileRepo={repos.profileRepo}
      />,
      {
        authStatus: 'unauthenticated',
        session: null,
        services: { notifications: repos.notificationRepo },
      },
    );

    await waitFor(() => expect(screen.getByTestId('home-course-course-1')).toBeTruthy());

    expect(screen.queryByText('Öğrenmeye Devam Et')).toBeNull();
    expect(screen.queryByTestId('home-enrolled-carousel')).toBeNull();
    expect(screen.queryByTestId('home-continue-card')).toBeNull();
    expect(screen.queryByText(/\d+\/\d+ ders/i)).toBeNull();
    expect(screen.queryByTestId('home-notifications-button')).toBeNull();

    expect(screen.getByTestId('home-guest-discovery')).toBeTruthy();
    expect(screen.getByTestId('home-guest-signin')).toBeTruthy();
    expect(screen.getByTestId('home-guest-register')).toBeTruthy();

    expect(repos.catalogRepo.listLearnerCourses).not.toHaveBeenCalled();
    expect(repos.bookmarkRepo.listBookmarks).not.toHaveBeenCalled();
    expect(repos.profileRepo.getProfile).not.toHaveBeenCalled();
    expect(repos.notificationRepo.listNotifications).not.toHaveBeenCalled();
  });

  it('HomeScreen does not leak personal sections even when authStatus is loading or session is stale while unauthenticated', async () => {
    const repos = makeRepos({
      activeEntries: [{ course: SAMPLE_COURSE, progress: ACTIVE_PROGRESS, lastLessonTitle: 'İlk Ders' }],
    });

    await renderWithAuth(
      <HomeScreen
        catalogRepo={repos.catalogRepo}
        publicCatalogRepo={repos.publicCatalogRepo}
        bookmarkRepo={repos.bookmarkRepo}
        profileRepo={repos.profileRepo}
      />,
      {
        authStatus: 'loading',
        session: USER_A_SESSION,
        services: { notifications: repos.notificationRepo },
      },
    );

    await waitFor(() => expect(screen.getByTestId('home-course-course-1')).toBeTruthy());
    expect(screen.queryByText('Öğrenmeye Devam Et')).toBeNull();
    expect(screen.queryByText(/0\/15 ders/i)).toBeNull();
    expect(screen.queryByTestId('home-notifications-button')).toBeNull();
    expect(repos.catalogRepo.listLearnerCourses).not.toHaveBeenCalled();
    expect(repos.notificationRepo.listNotifications).not.toHaveBeenCalled();
  });

  it('Authenticated user with active enrollment renders "Öğrenmeye Devam Et"; 0 active enrollments or completed-only never renders it', async () => {
    const activeRepos = makeRepos({
      activeEntries: [{ course: SAMPLE_COURSE, progress: ACTIVE_PROGRESS, lastLessonTitle: 'İlk Ders' }],
    });

    const first = await renderWithAuth(
      <HomeScreen
        catalogRepo={activeRepos.catalogRepo}
        bookmarkRepo={activeRepos.bookmarkRepo}
        profileRepo={activeRepos.profileRepo}
      />,
      {
        authStatus: 'authenticated',
        session: USER_A_SESSION,
      },
    );

    await waitFor(() => expect(screen.getByText('Öğrenmeye Devam Et')).toBeTruthy());
    expect(screen.getByTestId('home-enrolled-course-1')).toBeTruthy();
    expect(screen.getByText('0/15 ders')).toBeTruthy();
    await first.unmount();

    const completedOnlyRepos = makeRepos({
      activeEntries: [],
      completedEntries: [{ course: SAMPLE_COURSE, progress: COMPLETED_PROGRESS, lastLessonTitle: 'Son Ders' }],
    });

    const second = await renderWithAuth(
      <HomeScreen
        catalogRepo={completedOnlyRepos.catalogRepo}
        bookmarkRepo={completedOnlyRepos.bookmarkRepo}
        profileRepo={completedOnlyRepos.profileRepo}
      />,
      {
        authStatus: 'authenticated',
        session: USER_A_SESSION,
      },
    );

    await waitFor(() => expect(screen.getByTestId('home-completed-summary')).toBeTruthy());
    expect(screen.queryByText('Öğrenmeye Devam Et')).toBeNull();
    expect(screen.queryByTestId('home-enrolled-carousel')).toBeNull();
    await second.unmount();

    const zeroRepos = makeRepos({ activeEntries: [], completedEntries: [] });
    await renderWithAuth(
      <HomeScreen
        catalogRepo={zeroRepos.catalogRepo}
        bookmarkRepo={zeroRepos.bookmarkRepo}
        profileRepo={zeroRepos.profileRepo}
      />,
      {
        authStatus: 'authenticated',
        session: USER_A_SESSION,
      },
    );

    await waitFor(() => expect(screen.getByTestId('home-empty-continue')).toBeTruthy());
    expect(screen.queryByText('Öğrenmeye Devam Et')).toBeNull();
    expect(screen.queryByText(/\d+\/\d+ ders/i)).toBeNull();
  });

  it('Guest Profile renders Sign In, Create Account, Theme, Language, About, Privacy/Terms, Support with ZERO personal stats or repo calls', async () => {
    const repos = makeRepos();

    await renderWithAuth(<ProfileScreen profileRepo={repos.profileRepo} />, {
      authStatus: 'unauthenticated',
      session: null,
    });

    const guestProfile = await screen.findByTestId('profile-guest-view');
    expect(within(guestProfile).getByTestId('profile-guest-signin')).toBeTruthy();
    expect(within(guestProfile).getByTestId('profile-guest-register')).toBeTruthy();
    expect(within(guestProfile).getByTestId('profile-guest-theme-selector')).toBeTruthy();
    expect(within(guestProfile).getByTestId('profile-guest-language-selector')).toBeTruthy();
    expect(within(guestProfile).getByTestId('profile-guest-about')).toBeTruthy();
    expect(within(guestProfile).getByTestId('profile-guest-legal')).toBeTruthy();
    expect(within(guestProfile).getByTestId('profile-guest-privacy')).toBeTruthy();
    expect(within(guestProfile).getByTestId('profile-guest-support')).toBeTruthy();

    expect(screen.queryByTestId('profile-learning-summary')).toBeNull();
    expect(screen.queryByTestId('profile-learning-tools')).toBeNull();
    expect(screen.queryByTestId('profile-sign-out-row')).toBeNull();
    expect(screen.queryByText('İçerik Stüdyosu')).toBeNull();

    expect(repos.profileRepo.getProfile).not.toHaveBeenCalled();
    expect(mockGetLearningStats).not.toHaveBeenCalled();
    expect(mockGetStudyProgress).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('profile-guest-signin'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/login');
    await fireEvent.press(screen.getByTestId('profile-guest-register'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/register');
  });

  it('Guest MyLearning, Saved, Notifications, and EditProfile show clean guest prompts and fire ZERO personal queries', async () => {
    const repos = makeRepos({
      activeEntries: [{ course: SAMPLE_COURSE, progress: ACTIVE_PROGRESS, lastLessonTitle: 'İlk Ders' }],
      bookmarks: [
        {
          id: 'bm-1',
          profileId: 'user-a',
          itemType: 'course',
          itemId: 'course-1',
          bookmarked: true,
          revision: 1,
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
    });

    const myLearning = await renderWithAuth(<MyLearningScreen catalogRepo={repos.catalogRepo} />, {
      authStatus: 'unauthenticated',
      session: null,
    });
    expect(screen.getByTestId('my-learning-guest-state')).toBeTruthy();
    expect(screen.queryByTestId('my-learning-segment')).toBeNull();
    expect(repos.catalogRepo.listLearnerCourses).not.toHaveBeenCalled();
    await myLearning.unmount();

    const saved = await renderWithAuth(
      <SavedScreen catalogRepo={repos.catalogRepo} bookmarkRepo={repos.bookmarkRepo} />,
      { authStatus: 'unauthenticated', session: null },
    );
    expect(screen.getByTestId('saved-guest-state')).toBeTruthy();
    expect(repos.bookmarkRepo.listBookmarks).not.toHaveBeenCalled();
    expect(repos.catalogRepo.listCourses).not.toHaveBeenCalled();
    await saved.unmount();

    const notifications = await renderWithAuth(
      <NotificationsScreen notificationRepo={repos.notificationRepo} />,
      { authStatus: 'unauthenticated', session: null },
    );
    expect(screen.getByTestId('notifications-guest-state')).toBeTruthy();
    expect(repos.notificationRepo.listNotifications).not.toHaveBeenCalled();
    expect(mockListAnnouncements).not.toHaveBeenCalled();
    await notifications.unmount();

    await renderWithAuth(<EditProfileScreen profileRepo={repos.profileRepo} />, {
      authStatus: 'unauthenticated',
      session: null,
    });
    expect(screen.getByTestId('edit-profile-guest-state')).toBeTruthy();
    expect(repos.profileRepo.getProfile).not.toHaveBeenCalled();
  });

  it('Personal TanStack Query hooks fire ZERO repository requests when unauthenticated', async () => {
    const repos = makeRepos();

    function HookProbe() {
      useLearnerCourses(repos.catalogRepo, 'user-a', false, true, true);
      useLessonDetail(repos.catalogRepo, 'user-a', 'course-1', 'lesson-1');
      useQuiz(repos.assessmentRepo, 'user-a', 'quiz-1');
      useBookmarks(repos.bookmarkRepo, 'user-a');
      useProfile(repos.profileRepo, 'user-a');
      usePreferences(repos.profileRepo, 'user-a');
      useNotifications(repos.notificationRepo, 'user-a');
      return null;
    }

    await renderWithAuth(<HookProbe />, {
      authStatus: 'unauthenticated',
      session: null,
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(repos.catalogRepo.listLearnerCourses).not.toHaveBeenCalled();
    expect(repos.catalogRepo.getLesson).not.toHaveBeenCalled();
    expect(repos.assessmentRepo.getQuiz).not.toHaveBeenCalled();
    expect(repos.bookmarkRepo.listBookmarks).not.toHaveBeenCalled();
    expect(repos.profileRepo.getProfile).not.toHaveBeenCalled();
    expect(repos.profileRepo.getPreferences).not.toHaveBeenCalled();
    expect(repos.notificationRepo.listNotifications).not.toHaveBeenCalled();
  });

  it('Transition User A -> Logout -> Guest immediately removes all User A data from Home and Profile', async () => {
    const repos = makeRepos({
      activeEntries: [{ course: SAMPLE_COURSE, progress: ACTIVE_PROGRESS, lastLessonTitle: 'İlk Ders' }],
      notifications: [
        {
          id: 'n-1',
          profileId: 'user-a',
          title: 'User A Bildirimi',
          body: 'İçerik',
          kind: 'course',
          screenRoute: null,
          read: false,
          createdAt: '2026-12-01T00:00:00Z',
          readAt: null,
        },
      ],
    });

    function TransitionHarness() {
      const { signOutLocal } = useAuthGate();
      return (
        <>
          <HomeScreen
            catalogRepo={repos.catalogRepo}
            publicCatalogRepo={repos.publicCatalogRepo}
            bookmarkRepo={repos.bookmarkRepo}
            profileRepo={repos.profileRepo}
          />
          <ProfileScreen profileRepo={repos.profileRepo} />
          <React.Fragment>
            <ViewTrigger onPress={signOutLocal} />
          </React.Fragment>
        </>
      );
    }

    function ViewTrigger({ onPress }: { onPress: () => void }) {
      return (
        <Pressable testID="trigger-logout-to-guest" onPress={onPress}>
          <NativeText>Logout</NativeText>
        </Pressable>
      );
    }

    await renderWithAuth(<TransitionHarness />, {
      authStatus: 'authenticated',
      session: USER_A_SESSION,
      services: { notifications: repos.notificationRepo },
    });

    await waitFor(() => {
      expect(screen.getByText('Öğrenmeye Devam Et')).toBeTruthy();
      expect(screen.getByText('0/15 ders')).toBeTruthy();
      expect(screen.getByText('Ayşe Yılmaz')).toBeTruthy();
      expect(screen.getByTestId('home-notifications-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('trigger-logout-to-guest'));

    await waitFor(() => {
      expect(screen.getByTestId('home-guest-discovery')).toBeTruthy();
      expect(screen.getByTestId('profile-guest-view')).toBeTruthy();
    });

    expect(screen.queryByText('Öğrenmeye Devam Et')).toBeNull();
    expect(screen.queryByText('0/15 ders')).toBeNull();
    expect(screen.queryByTestId('home-enrolled-carousel')).toBeNull();
    expect(screen.queryByTestId('home-notifications-button')).toBeNull();
    expect(screen.queryByText('Ayşe Yılmaz')).toBeNull();
    expect(screen.queryByText('ayse@beun.edu.tr')).toBeNull();
    expect(screen.queryByTestId('profile-learning-summary')).toBeNull();
  });

  it('enterGuestMode() clears authenticated state and renders clean Guest Home without Continue Learning', async () => {
    const repos = makeRepos({
      activeEntries: [{ course: SAMPLE_COURSE, progress: ACTIVE_PROGRESS, lastLessonTitle: 'İlk Ders' }],
    });

    function GuestModeHarness() {
      const { enterGuestMode } = useAuthGate();
      return (
        <>
          <HomeScreen
            catalogRepo={repos.catalogRepo}
            publicCatalogRepo={repos.publicCatalogRepo}
            bookmarkRepo={repos.bookmarkRepo}
            profileRepo={repos.profileRepo}
          />
          <Pressable testID="trigger-enter-guest" onPress={enterGuestMode}>
            <NativeText>Enter Guest</NativeText>
          </Pressable>
        </>
      );
    }

    await renderWithAuth(<GuestModeHarness />, {
      authStatus: 'authenticated',
      session: USER_A_SESSION,
    });

    await waitFor(() => expect(screen.getByText('Öğrenmeye Devam Et')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('trigger-enter-guest'));

    await waitFor(() => expect(screen.getByTestId('home-guest-discovery')).toBeTruthy());
    expect(screen.queryByText('Öğrenmeye Devam Et')).toBeNull();
    expect(screen.queryByText('0/15 ders')).toBeNull();
    expect(screen.queryByTestId('home-notifications-button')).toBeNull();
  });
});
