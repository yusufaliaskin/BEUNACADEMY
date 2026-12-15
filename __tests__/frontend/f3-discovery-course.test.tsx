import React from 'react';
import { Dimensions, Share } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppError, err, ok } from '@/contracts/errors';
import type {
  BookmarkItem,
  Category,
  CourseDetail,
  CourseProgress,
  CourseSummary,
  Enrollment,
  PaginatedResult,
  UserProfile,
} from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogCourseSummary, PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import type { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { AppServicesProvider } from '@/providers/AppServicesProvider';
import { clearPendingProtectedPath, consumePendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { HomeScreen } from '@/features/home/ui/HomeScreen';
import { ExploreScreen } from '@/features/discovery/ui/ExploreScreen';
import { CategoryDetailScreen } from '@/features/discovery/ui/CategoryDetailScreen';
import { SearchScreen } from '@/features/search/ui/SearchScreen';
import { CourseDetailScreen } from '@/features/courses/ui/CourseDetailScreen';
import { CoursePreviewScreen } from '@/features/courses/ui/CoursePreviewScreen';
import { CurriculumScreen } from '@/features/courses/ui/CurriculumScreen';
import { MyLearningScreen } from '@/features/library/ui/MyLearningScreen';
import { SavedScreen } from '@/features/library/ui/SavedScreen';

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: mockBack,
    setParams: jest.fn(),
  }),
  useLocalSearchParams: () => ({ id: 'course-1' }),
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
      set(next: number) { this.value = next; },
    }),
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => false,
    withSpring: (v: number) => v,
    withTiming: (v: number) => v,
    cancelAnimation: jest.fn(),
    interpolate: (value: number, input: readonly number[], output: readonly number[]) => {
      if (value <= input[0]!) return output[0]!;
      const last = input.length - 1;
      if (value >= input[last]!) return output[last]!;
      for (let i = 0; i < last; i += 1) {
        const from = input[i]!;
        const to = input[i + 1]!;
        if (value <= to) {
          const t = to === from ? 0 : (value - from) / (to - from);
          return output[i]! + t * (output[i + 1]! - output[i]!);
        }
      }
      return output[last]!;
    },
    runOnJS: <A extends unknown[]>(fn: (...args: A) => unknown) => fn,
    // Layout/entering builders used by ModuleAccordion: `X.duration(...)` must return
    // an animation descriptor, matching the real reanimated builder contract.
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
  const actual = jest.requireActual<typeof import('react-native-gesture-handler')>('react-native-gesture-handler');
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const Native = jest.requireActual<typeof import('react-native')>('react-native');
  // Copy export descriptors instead of spreading `actual`: spreading evaluates every
  // gesture-handler getter, including the deprecated `LegacyDrawerLayoutAndroid`
  // re-export of React Native's `DrawerLayoutAndroid`, which logs a deprecation warning.
  // Descriptor copy keeps the real module surface lazy, so the warning still fires
  // only if deprecated API is actually read.
  const descriptors: Record<string, PropertyDescriptor> = { ...Object.getOwnPropertyDescriptors(actual) };
  delete descriptors.GestureDetector;
  delete descriptors.GestureHandlerRootView;
  const mocked = Object.create(Object.getPrototypeOf(actual), descriptors) as Record<string, unknown>;
  mocked.GestureDetector = ({ children }: { children: React.ReactNode }) => children;
  mocked.GestureHandlerRootView = ({ children, style }: { children?: React.ReactNode; style?: React.ComponentProps<typeof Native.View>['style'] }) =>
    ReactActual.createElement(Native.View, { style }, children);
  return mocked;
});

const SAMPLE_CATEGORIES: readonly Category[] = [
  {
    id: 'cat-cs',
    slug: 'bilgisayar-muhendisligi',
    name: 'Bilgisayar Mühendisliği',
    description: 'Algoritmalar ve yazılım temelleri',
    accent: '#00AEC7',
    artworkKey: null,
    position: 1,
  },
  {
    id: 'cat-math',
    slug: 'matematik',
    name: 'Matematik',
    description: null,
    accent: '#E30A17',
    artworkKey: null,
    position: 2,
  },
];

const COURSE_1: CourseSummary = {
  id: 'course-1',
  slug: 'algoritma-temelleri',
  categoryId: 'cat-cs',
  category: { id: 'cat-cs', slug: 'bilgisayar-muhendisligi', name: 'Bilgisayar Mühendisliği', accent: '#00AEC7' },
  title: 'Algoritma ve Veri Yapıları',
  subtitle: 'Temel problem çözme teknikleri',
  description: 'Zaman ve alan karmaşıklığı ile temel veri yapıları.',
  coverKey: null,
  coverUrl: null,
  difficulty: 'beginner',
  language: 'tr',
  estimatedMinutes: 180,
  skills: ['Algoritmalar'],
  published: true,
  contentVersion: 1,
  moduleCount: 2,
  lessonCount: 6,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

const COURSE_2: CourseSummary = {
  id: 'course-2',
  slug: 'lineer-cebir',
  categoryId: 'cat-math',
  category: { id: 'cat-math', slug: 'matematik', name: 'Matematik', accent: '#E30A17' },
  title: 'Lineer Cebir',
  subtitle: null,
  description: null,
  coverKey: null,
  coverUrl: null,
  difficulty: 'intermediate',
  language: 'tr',
  estimatedMinutes: null,
  skills: [],
  published: true,
  contentVersion: 1,
  moduleCount: null,
  lessonCount: null,
  createdAt: '2026-01-03T00:00:00Z',
  updatedAt: '2026-01-04T00:00:00Z',
};

const SAMPLE_COURSES: readonly CourseSummary[] = [COURSE_1, COURSE_2];

function makeCourseDetail(enrolled = false): CourseDetail {
  const enrollment: Enrollment | null = enrolled
    ? {
        id: 'enr-1',
        profileId: 'user-1',
        courseId: 'course-1',
        enrolledAt: '2026-01-10T00:00:00Z',
        completedAt: null,
      }
    : null;

  const progress: CourseProgress | null = enrolled
    ? {
        id: 'prog-1',
        profileId: 'user-1',
        courseId: 'course-1',
        percent: 50,
        completedLessons: 1,
        totalLessons: 2,
        completedModules: 0,
        totalModules: 1,
        lastLessonId: 'lesson-2',
        lastActivityAt: '2026-01-11T00:00:00Z',
        completedAt: null,
      }
    : null;

  return {
    course: COURSE_1,
    outcomes: ['Zaman karmaşıklığı analizi yapabilmek'],
    prerequisites: ['Temel programlama bilgisi'],
    targetAudience: 'Mühendislik öğrencileri',
    instructorName: null,
    instructorTitle: null,
    modules: [
      {
        id: 'mod-1',
        courseId: 'course-1',
        name: 'Giriş ve Karmaşıklık',
        description: null,
        position: 1,
        completionRequirement: 'all',
        lessons: [
          {
            id: 'lesson-1',
            moduleId: 'mod-1',
            title: 'Büyük O Gösterimi',
            type: 'reading',
            estimatedMinutes: 15,
            objective: null,
            blocksVersion: 1,
            completionRule: 'view',
            preview: true,
            position: 1,
            xpReward: 10,
          },
          {
            id: 'lesson-2',
            moduleId: 'mod-1',
            title: 'Bağlı Listeler',
            type: 'video',
            estimatedMinutes: 25,
            objective: null,
            blocksVersion: 1,
            completionRule: 'view',
            preview: false,
            position: 2,
            xpReward: 20,
          },
        ],
      },
    ],
    enrollment,
    progress,
    completedLessonIds: enrolled ? ['lesson-1'] : [],
    bookmarked: false,
  };
}

function makeMockRepos(overrides?: {
  listCategories?: jest.Mock;
  listCourses?: jest.Mock;
  getCourse?: jest.Mock;
  enroll?: jest.Mock;
  listBookmarks?: jest.Mock;
  setBookmark?: jest.Mock;
  getProfile?: jest.Mock;
  listLearnerCourses?: jest.Mock;
  resolveLessonCourse?: jest.Mock;
}) {
  const catalogRepo = {
    listCategories: overrides?.listCategories ?? jest.fn().mockResolvedValue(ok(SAMPLE_CATEGORIES)),
    listCourses:
      overrides?.listCourses ??
      jest.fn().mockResolvedValue(
        ok<PaginatedResult<CourseSummary>>({
          items: SAMPLE_COURSES,
          nextCursor: null,
          hasMore: false,
        }),
      ),
    getCourse: overrides?.getCourse ?? jest.fn().mockResolvedValue(ok(makeCourseDetail(false))),
    getLesson: jest.fn(),
    listLearnerCourses: overrides?.listLearnerCourses ?? jest.fn().mockResolvedValue(ok({ items: [], nextCursor: null, hasMore: false })),
    resolveLessonCourse: overrides?.resolveLessonCourse ?? jest.fn().mockResolvedValue(ok('course-1')),
    enroll:
      overrides?.enroll ??
      jest.fn().mockResolvedValue(
        ok<Enrollment>({
          id: 'enr-1',
          profileId: 'user-1',
          courseId: 'course-1',
          enrolledAt: '2026-01-10T00:00:00Z',
          completedAt: null,
        }),
      ),
  } as unknown as SupabaseCatalogRepository;

  const bookmarkRepo = {
    listBookmarks: overrides?.listBookmarks ?? jest.fn().mockResolvedValue(ok([])),
    setBookmark:
      overrides?.setBookmark ??
      jest.fn().mockImplementation(async (input) =>
        ok<BookmarkItem>({
          id: `bm-${input.itemId}`,
          profileId: 'user-1',
          itemType: input.itemType,
          itemId: input.itemId,
          bookmarked: input.desiredState,
          revision: input.expectedRevision + 1,
          updatedAt: new Date().toISOString(),
        }),
      ),
  } as unknown as SupabaseBookmarkRepository;

  const profileRepo = {
    getProfile:
      overrides?.getProfile ??
      jest.fn().mockResolvedValue(
        ok<UserProfile>({
          id: 'user-1',
          displayName: 'Ayşe Yılmaz',
          username: 'ayse',
          avatarId: null,
          avatarUrl: null,
          bio: null,
          role: 'user',
          onboardingCompleted: true,
          onboardingStep: 3,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        }),
      ),
  } as unknown as SupabaseProfileRepository;

  return { catalogRepo, bookmarkRepo, profileRepo };
}

async function renderWithProviders(
  ui: React.ReactElement,
  theme: 'light' | 'dark' = 'light',
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });

  const rendered = await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 375, height: 812 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ThemeProvider initialPreference={theme}>
        <AuthGateProvider initialStatus="authenticated">
          <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  activeRenderResources.push({ queryClient, unmount: rendered.unmount });
  return rendered;
}

const activeRenderResources: { queryClient: QueryClient; unmount: () => void }[] = [];

describe('F3 — Discovery, Search, Course & Library UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(async () => {
    clearPendingProtectedPath();
    while (activeRenderResources.length > 0) {
      const resource = activeRenderResources.pop();
      await resource?.unmount();
      resource?.queryClient.clear();
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('1. HomeScreen', () => {
    it('renders public catalog fields and opens the real course slug without private actions', async () => {
      const course: PublicCatalogCourseSummary = {
        id: 'course-public-1',
        slug: 'gercek-kurs-slug',
        title: 'Açık kurs',
        subtitle: null,
        description: null,
        coverKey: null,
        difficulty: 'beginner',
        language: 'tr',
        estimatedMinutes: null,
        category: { slug: 'bilgisayar', name: 'Bilgisayar' },
      };
      const publicCatalogRepo: PublicCatalogRepository = {
        listCategories: jest.fn().mockResolvedValue(ok([{ slug: 'bilgisayar', name: 'Bilgisayar' }])),
        listCourses: jest.fn().mockResolvedValue(ok({ items: [course], nextCursor: null, hasMore: false })),
        getCourse: jest.fn(),
      };
      const { catalogRepo, bookmarkRepo, profileRepo } = makeMockRepos();

      await renderWithProviders(
        <HomeScreen
          catalogRepo={catalogRepo}
          publicCatalogRepo={publicCatalogRepo}
          bookmarkRepo={bookmarkRepo}
          profileRepo={profileRepo}
          accountIdOverride={null}
        />,
      );

      await waitFor(() => expect(screen.getByTestId('home-course-course-public-1')).toBeTruthy());
      expect(screen.queryByLabelText('Kaydet')).toBeNull();
      await fireEvent.press(screen.getByTestId('home-course-course-public-1'));
      expect(mockPush).toHaveBeenCalledWith('/course/gercek-kurs-slug');
    });

    it('lets guests discover courses without requesting private learner data', async () => {
      const listLearnerCourses = jest.fn();
      const { catalogRepo, bookmarkRepo, profileRepo } = makeMockRepos({ listLearnerCourses });

      await renderWithProviders(
        <HomeScreen
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          profileRepo={profileRepo}
          accountIdOverride={null}
        />,
      );

      await waitFor(() => expect(screen.getByTestId('home-guest-discovery')).toBeTruthy());
      expect(listLearnerCourses).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByText('Kursları Keşfet'));
      expect(mockPush).toHaveBeenCalledWith('/(tabs)/explore');
    });

    it('renders search trigger, empty continue CTA, categories, and course rail with real handlers', async () => {
      const { catalogRepo, bookmarkRepo, profileRepo } = makeMockRepos();

      await renderWithProviders(
        <HomeScreen
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          profileRepo={profileRepo}
          accountIdOverride="user-1"
        />,
      );

      await waitFor(() => {
        expect(screen.queryByText(/Merhaba/i)).toBeNull();
        expect(screen.getByText('Algoritma ve Veri Yapıları')).toBeTruthy();
        expect(screen.getByTestId('home-empty-continue')).toBeTruthy();
      });

      // Zero fake price / stars / review counts
      expect(screen.queryByText(/₺|\$|★|öğrenci|satın al/i)).toBeNull();

      await fireEvent.press(screen.getByTestId('home-search-trigger'));
      expect(mockPush).toHaveBeenCalledWith('/(tabs)/search');

      await fireEvent.press(screen.getByTestId('home-notifications-button'));
      expect(mockPush).toHaveBeenCalledWith('/notifications');

      await fireEvent.press(screen.getByTestId('home-profile-button'));
      expect(mockPush).toHaveBeenCalledWith('/profile');

      await fireEvent.press(screen.getByText('Kursları Keşfet'));
      expect(mockPush).toHaveBeenCalledWith('/(tabs)/explore');

      await fireEvent.press(screen.getByTestId('home-category-bilgisayar-muhendisligi'));
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(tabs)/explore',
        params: { category: 'bilgisayar-muhendisligi' },
      });

      await fireEvent.press(screen.getByTestId('home-course-course-1'));
      expect(mockPush).toHaveBeenCalledWith('/course/course-1');
    });

    it('renders ContinueCard and offline banner without the retired sync badge', async () => {
      const { catalogRepo, bookmarkRepo, profileRepo } = makeMockRepos();

      await renderWithProviders(
        <HomeScreen
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          profileRepo={profileRepo}
          accountIdOverride="user-1"
          isOffline={true}
          continueLearning={{
            courseId: 'course-1',
            courseTitle: 'Algoritma ve Veri Yapıları',
            lessonId: 'lesson-2',
            lessonTitle: 'Bağlı Listeler',
            categoryName: 'Bilgisayar Mühendisliği',
            progressPercent: 50,
          }}
        />,
        'dark',
      );

      await waitFor(() => {
        expect(screen.getByTestId('home-continue-card')).toBeTruthy();
        expect(screen.getByTestId('home-offline-banner')).toBeTruthy();
        expect(screen.queryByTestId('home-pending-badge')).toBeNull();
      });

      await fireEvent.press(screen.getByText('Devam Et'));
      expect(mockPush).toHaveBeenCalledWith({ pathname: '/lesson/[id]', params: { id: 'lesson-2', courseId: 'course-1' } });
    });

    it('renders error state and retries on press', async () => {
      const listCourses = jest.fn().mockResolvedValue(
        err(
          new AppError({
            code: 'NETWORK',
            messageKey: 'error.server',
            safeMessage: 'Sunucuya ulaşılamadı.',
          }),
        ),
      );
      const listCategories = jest.fn().mockResolvedValue(
        err(
          new AppError({
            code: 'NETWORK',
            messageKey: 'error.server',
            safeMessage: 'Sunucuya ulaşılamadı.',
          }),
        ),
      );
      const { catalogRepo, bookmarkRepo, profileRepo } = makeMockRepos({
        listCourses,
        listCategories,
      });

      await renderWithProviders(
        <HomeScreen
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          profileRepo={profileRepo}
          accountIdOverride="user-1"
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('home-error-state')).toBeTruthy();
      });

      await fireEvent.press(screen.getByText('Tekrar dene'));
      expect(listCourses).toHaveBeenCalledTimes(2);
    });

    it('shows the course feed error when categories load successfully', async () => {
      const listCourses = jest.fn().mockResolvedValue(
        err(new AppError({ code: 'NETWORK', messageKey: 'error.server', safeMessage: 'Kurslar yüklenemedi.' })),
      );
      const { catalogRepo, bookmarkRepo, profileRepo } = makeMockRepos({ listCourses });
      await renderWithProviders(
        <HomeScreen catalogRepo={catalogRepo} bookmarkRepo={bookmarkRepo} profileRepo={profileRepo} accountIdOverride="user-1" />,
      );

      await waitFor(() => expect(screen.getByTestId('home-courses-error')).toBeTruthy());
      expect(screen.getByText('Kategoriler')).toBeTruthy();
    });
  });

  describe('2. ExploreScreen & CategoryDetailScreen (320dp & 390dp, filters, pagination)', () => {
    it('opens courses from a local public category by slug', async () => {
      const publicCatalogRepo: PublicCatalogRepository = {
        getCourse: jest.fn(),
        listCategories: jest.fn().mockResolvedValue(ok([{ slug: 'bilgisayar', name: 'Bilgisayar' }])),
        listCourses: jest.fn().mockResolvedValue(ok({ items: [{ id: 'course-1', slug: 'algoritma-temelleri',
          title: 'Algoritma', subtitle: null, description: null, coverKey: null, difficulty: 'beginner',
          language: 'tr', estimatedMinutes: null, category: { slug: 'bilgisayar', name: 'Bilgisayar' } }], nextCursor: null, hasMore: false })),
      };
      await renderWithProviders(<CategoryDetailScreen categoryId="bilgisayar" publicCatalogRepo={publicCatalogRepo} accountIdOverride={null} />);
      await waitFor(() => expect(screen.getByTestId('category-course-course-1')).toBeTruthy());
      expect(publicCatalogRepo.listCourses).toHaveBeenCalledWith(expect.objectContaining({ category: 'bilgisayar' }));
      await fireEvent.press(screen.getByTestId('category-course-course-1'));
      expect(mockPush).toHaveBeenCalledWith('/course/algoritma-temelleri');
    });
    it('discards a load-more response after the category scope changes', async () => {
      const staleCourse: CourseSummary = { ...COURSE_2, id: 'course-stale', slug: 'stale-course', title: 'Eski sonuç' };
      let resolveLoadMore!: (result: ReturnType<typeof ok<PaginatedResult<CourseSummary>>>) => void;
      const pendingLoadMore = new Promise<ReturnType<typeof ok<PaginatedResult<CourseSummary>>>>((resolve) => {
        resolveLoadMore = resolve;
      });
      const listCourses = jest.fn()
        .mockResolvedValueOnce(ok<PaginatedResult<CourseSummary>>({ items: [COURSE_1], nextCursor: 'cursor-2', hasMore: true }))
        .mockImplementationOnce(() => pendingLoadMore)
        .mockResolvedValueOnce(ok<PaginatedResult<CourseSummary>>({ items: [COURSE_2], nextCursor: null, hasMore: false }));
      const { catalogRepo, bookmarkRepo } = makeMockRepos({ listCourses });

      await renderWithProviders(
        <ExploreScreen catalogRepo={catalogRepo} bookmarkRepo={bookmarkRepo} accountIdOverride="user-1" />,
      );
      await waitFor(() => expect(screen.getByTestId('explore-course-course-1')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('explore-load-more'));
      await fireEvent.press(screen.getByTestId('explore-cat-bilgisayar-muhendisligi'));
      await waitFor(() => expect(screen.getByTestId('explore-course-course-2')).toBeTruthy());

      await act(async () => {
        resolveLoadMore(ok<PaginatedResult<CourseSummary>>({ items: [staleCourse], nextCursor: null, hasMore: false }));
        await pendingLoadMore;
      });
      expect(screen.queryByTestId('explore-course-course-stale')).toBeNull();
    });

    it('supports FilterBottomSheet apply/clear, cursor pagination, and 320dp/390dp layouts', async () => {
      const listCourses = jest
        .fn()
        .mockResolvedValueOnce(
          ok<PaginatedResult<CourseSummary>>({
            items: [COURSE_1],
            nextCursor: 'cursor-2',
            hasMore: true,
          }),
        )
        .mockResolvedValueOnce(
          ok<PaginatedResult<CourseSummary>>({
            items: [COURSE_2],
            nextCursor: null,
            hasMore: false,
          }),
        )
        .mockResolvedValue(
          ok<PaginatedResult<CourseSummary>>({
            items: [COURSE_1],
            nextCursor: null,
            hasMore: false,
          }),
        );

      const { catalogRepo, bookmarkRepo } = makeMockRepos({ listCourses });

      // 390dp standard width
      jest.spyOn(Dimensions, 'get').mockReturnValue({
        width: 390,
        height: 844,
        scale: 2,
        fontScale: 1,
      });

      await renderWithProviders(
        <ExploreScreen
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          accountIdOverride="user-1"
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('explore-course-course-1')).toBeTruthy();
        expect(screen.getByTestId('explore-load-more')).toBeTruthy();
      });

      // Cursor pagination
      await fireEvent.press(screen.getByTestId('explore-load-more'));
      await waitFor(() => {
        expect(screen.getByTestId('explore-course-course-2')).toBeTruthy();
      });

      // Open FilterBottomSheet & apply difficulty filter
      await fireEvent.press(screen.getByTestId('explore-filter-button'));
      await fireEvent.press(screen.getByTestId('filter-difficulty-beginner'));
      await fireEvent.press(screen.getByTestId('filter-apply-button'));

      await waitFor(() => {
        expect(listCourses).toHaveBeenCalledWith(
          expect.objectContaining({ difficulty: 'beginner', sort: 'newest' }),
        );
      });

      // 320dp compact width check
      jest.spyOn(Dimensions, 'get').mockReturnValue({
        width: 320,
        height: 568,
        scale: 2,
        fontScale: 1,
      });

      await renderWithProviders(
        <CategoryDetailScreen
          categoryId="cat-cs"
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          accountIdOverride="user-1"
        />,
      );

      await waitFor(() => {
        expect(screen.getAllByText('Bilgisayar Mühendisliği').length).toBeGreaterThan(0);
      });
    });
  });

  describe('3. SearchScreen (debounce, stale response ignore, states)', () => {
    it('searches the public catalog and opens its slug', async () => {
      const publicCatalogRepo: PublicCatalogRepository = {
        listCategories: jest.fn(), getCourse: jest.fn(),
        listCourses: jest.fn().mockResolvedValue(ok({ items: [{ id: 'course-1', slug: 'algoritma-temelleri',
          title: 'Algoritma', subtitle: null, description: null, coverKey: 'covers/algoritma.png',
          coverUrl: 'https://cdn.example/covers/algoritma.png', difficulty: 'beginner',
          language: 'tr', estimatedMinutes: null, category: { slug: 'bilgisayar', name: 'Bilgisayar' } }], nextCursor: null, hasMore: false })),
      };
      await renderWithProviders(<SearchScreen publicCatalogRepo={publicCatalogRepo} accountIdOverride={null} debounceMs={1} />);
      await fireEvent.changeText(screen.getByTestId('search-input'), 'algo');
      await waitFor(() => expect(screen.getByTestId('search-result-course-1')).toBeTruthy());
      expect(screen.getByTestId('search-result-course-1-cover-image').props.source).toEqual({
        uri: 'https://cdn.example/covers/algoritma.png',
      });
      expect(publicCatalogRepo.listCourses).toHaveBeenCalledWith({ query: 'algo', limit: 25 });
      await fireEvent.press(screen.getByTestId('search-result-course-1'));
      expect(mockPush).toHaveBeenCalledWith('/course/algoritma-temelleri');
    });
    it('debounces input and ignores stale responses from earlier queries', async () => {
      let resolveFirst!: (val: ReturnType<typeof ok<PaginatedResult<CourseSummary>>>) => void;
      const firstPromise = new Promise<ReturnType<typeof ok<PaginatedResult<CourseSummary>>>>(
        (resolve) => {
          resolveFirst = resolve;
        },
      );

      const listCourses = jest
        .fn()
        .mockImplementationOnce(() => firstPromise)
        .mockResolvedValueOnce(
          ok<PaginatedResult<CourseSummary>>({
            items: [COURSE_2],
            nextCursor: null,
            hasMore: false,
          }),
        );

      const { catalogRepo, bookmarkRepo } = makeMockRepos({ listCourses });

      await renderWithProviders(
        <SearchScreen
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          accountIdOverride="user-1"
          debounceMs={20}
        />,
      );

      expect(screen.getByTestId('search-empty-state')).toBeTruthy();

      // First query
      await fireEvent.changeText(screen.getByTestId('search-input'), 'algo');
      await waitFor(() => {
        expect(listCourses).toHaveBeenCalledTimes(1);
      });

      // Second query supersedes first before first resolves
      await fireEvent.changeText(screen.getByTestId('search-input'), 'lineer');

      await waitFor(() => {
        expect(screen.getByTestId('search-result-course-2')).toBeTruthy();
      });

      // Resolve stale first query — must NOT overwrite second query's results
      await act(async () => {
        resolveFirst(
          ok<PaginatedResult<CourseSummary>>({
            items: [COURSE_1],
            nextCursor: null,
            hasMore: false,
          }),
        );
      });

      expect(screen.queryByTestId('search-result-course-1')).toBeNull();
      expect(screen.getByTestId('search-result-course-2')).toBeTruthy();
    });

    it('shows no-results state when query matches zero courses', async () => {
      const listCourses = jest.fn().mockResolvedValue(
        ok<PaginatedResult<CourseSummary>>({
          items: [],
          nextCursor: null,
          hasMore: false,
        }),
      );
      const { catalogRepo, bookmarkRepo } = makeMockRepos({ listCourses });

      await renderWithProviders(
        <SearchScreen
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          accountIdOverride="user-1"
          debounceMs={20}
        />,
      );

      await fireEvent.changeText(screen.getByTestId('search-input'), 'olmayankurs');

      await waitFor(() => {
        expect(screen.getByTestId('search-no-results-state')).toBeTruthy();
      });
    });
  });

  describe('4. CourseDetailScreen & CurriculumScreen', () => {
    it('course preview shows one CTA and hides the sample card when no preview exists', async () => {
      const publicCatalogRepo: PublicCatalogRepository = {
        listCategories: jest.fn(), listCourses: jest.fn(),
        getCourse: jest.fn().mockResolvedValue(ok({
          id: 'course-1', slug: 'algoritma-temelleri', title: 'Algoritma', subtitle: null,
          description: null, coverKey: null, difficulty: 'beginner', language: 'tr',
          estimatedMinutes: null, category: null, modules: [],
        })),
        getPreview: jest.fn().mockResolvedValue(ok({
          courseId: 'course-1', courseSlug: 'algoritma-temelleri',
          available: false, lesson: null, blocks: [],
        })),
      };
      const catalogRepo = { getCourse: jest.fn().mockResolvedValue(err(new AppError({
        code: 'NOT_FOUND', messageKey: 'catalog.courseNotFound', safeMessage: 'Bulunamadı.',
      }))) };
      await renderWithProviders(
        <AppServicesProvider services={{ catalog: catalogRepo } as never}>
          <CoursePreviewScreen slug="algoritma-temelleri" previewRepo={publicCatalogRepo} />
        </AppServicesProvider>,
      );
      await waitFor(() => expect(screen.getAllByTestId('course-preview-cta')).toHaveLength(1));
      expect(screen.queryByTestId('course-preview-player')).toBeNull();
      expect(screen.queryByTestId('course-preview-blocks')).toBeNull();
    });

    it('opens the enrolment view for a signed-in learner following a public course link', async () => {
      const detail = makeCourseDetail(false);
      const publicCatalogRepo: PublicCatalogRepository = {
        listCategories: jest.fn(), listCourses: jest.fn(),
        getCourse: jest.fn().mockResolvedValue(ok({
          id: detail.course.id, slug: detail.course.slug, title: detail.course.title,
          subtitle: null, description: null, coverKey: null, difficulty: 'beginner',
          language: 'tr', estimatedMinutes: null, category: null, modules: [],
        })),
      };
      const { catalogRepo, bookmarkRepo } = makeMockRepos();
      await renderWithProviders(<CourseDetailScreen courseId="algoritma-temelleri" publicCatalogRepo={publicCatalogRepo}
        catalogRepo={catalogRepo} bookmarkRepo={bookmarkRepo} accountIdOverride="user-1" />);
      await waitFor(() => expect(screen.getByText('Kursa Başla')).toBeTruthy());
      expect(catalogRepo.getCourse).toHaveBeenCalledWith('course-1');
    });

    it('returns guests to the selected course after sign-in', async () => {
      const publicCatalogRepo: PublicCatalogRepository = {
        listCategories: jest.fn(), listCourses: jest.fn(),
        getCourse: jest.fn().mockResolvedValue(ok({
          id: 'course-1', slug: 'algoritma-temelleri', title: 'Algoritma', subtitle: null,
          description: null, coverKey: null, difficulty: 'beginner', language: 'tr',
          estimatedMinutes: null, category: null, modules: [],
        })),
      };
      await renderWithProviders(<CourseDetailScreen courseId="algoritma-temelleri"
        publicCatalogRepo={publicCatalogRepo} accountIdOverride={null} />);
      await waitFor(() => expect(screen.getByTestId('course-primary-cta')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('course-primary-cta'));
      await waitFor(() => expect(screen.getByTestId('course-auth-sheet')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('course-auth-sheet-login'));
      expect(mockPush).toHaveBeenCalledWith('/(auth)/login');
      expect(consumePendingProtectedPath()).toBe('/course/algoritma-temelleri');
    });

    it('lets a guest read the published preview without enrolling', async () => {
      const publicCatalogRepo: PublicCatalogRepository = {
        listCategories: jest.fn(), listCourses: jest.fn(),
        getCourse: jest.fn().mockResolvedValue(ok({ id: 'course-1', slug: 'algoritma-temelleri',
          title: 'Algoritma', subtitle: null, description: null, coverKey: null,
          difficulty: 'beginner', language: 'tr', estimatedMinutes: null, category: null, modules: [] })),
        getPreview: jest.fn().mockResolvedValue(ok({ courseId: 'course-1', courseSlug: 'algoritma-temelleri',
          available: true, lesson: { id: 'lesson-1', title: 'İlk ders', type: 'reading', position: 1, estimatedMinutes: 5 },
          blocks: [{ id: 'block-1', type: 'paragraph', position: 1, payload: { text: 'Gerçek önizleme metni' } }] })),
      };
      await renderWithProviders(<CourseDetailScreen courseId="algoritma-temelleri"
        publicCatalogRepo={publicCatalogRepo} accountIdOverride={null} />);
      await waitFor(() => expect(screen.getByText('Dersi önizle')).toBeTruthy());
      await fireEvent.press(screen.getByText('Dersi önizle'));
      await waitFor(() => expect(screen.getByText('Gerçek önizleme metni')).toBeTruthy());
      expect(screen.getByText('İlk ders')).toBeTruthy();
    });

    it('omits null metadata, handles enroll, share, and module locked/completed states', async () => {
      const shareSpy = jest
        .spyOn(Share, 'share')
        .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
      const getCourse = jest
        .fn()
        .mockResolvedValueOnce(ok(makeCourseDetail(false)))
        .mockResolvedValue(ok(makeCourseDetail(true)));
      const { catalogRepo, bookmarkRepo } = makeMockRepos({ getCourse });

      await renderWithProviders(
        <CourseDetailScreen
          courseId="course-1"
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          accountIdOverride="user-1"
        />,
      );

      await waitFor(() => {
        expect(screen.getAllByText('Algoritma ve Veri Yapıları').length).toBeGreaterThanOrEqual(1);
      });

      // Null instructorName must not render instructor card
      expect(screen.queryByTestId('course-instructor-card')).toBeNull();

      // Share CTA
      await fireEvent.press(screen.getByTestId('course-share-button'));
      expect(shareSpy).toHaveBeenCalledTimes(1);

      // Switch to Curriculum segment before enrollment: lesson-2 is locked
      await fireEvent.press(screen.getByLabelText('Müfredat'));
      expect(screen.getByText('Kilitli')).toBeTruthy();

      // Enroll primary CTA
      await fireEvent.press(screen.getByTestId('course-primary-cta'));
      await waitFor(() => {
        expect(catalogRepo.enroll).toHaveBeenCalledWith(
          expect.objectContaining({ courseId: 'course-1' }),
        );
      });

      // View full curriculum CTA
      await fireEvent.press(screen.getByTestId('course-view-curriculum-button'));
      expect(mockPush).toHaveBeenCalledWith('/course/course-1/curriculum');
    });

    it('collapses and reopens the initially expanded first module', async () => {
      const { catalogRepo, bookmarkRepo } = makeMockRepos();
      await renderWithProviders(<CourseDetailScreen courseId="course-1" catalogRepo={catalogRepo}
        bookmarkRepo={bookmarkRepo} accountIdOverride="user-1" />);
      await waitFor(() => expect(screen.getByTestId('course-primary-cta')).toBeTruthy());
      await fireEvent.press(screen.getByLabelText('Müfredat'));
      expect(screen.getByTestId('lesson-row-lesson-1')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('course-module-mod-1-header'));
      expect(screen.queryByTestId('lesson-row-lesson-1')).toBeNull();
      await fireEvent.press(screen.getByTestId('course-module-mod-1-header'));
      expect(screen.getByTestId('lesson-row-lesson-1')).toBeTruthy();
    });

    it('passes the course id when opening a lesson from course detail', async () => {
      const { catalogRepo, bookmarkRepo } = makeMockRepos({
        getCourse: jest.fn().mockResolvedValue(ok(makeCourseDetail(true))),
      });
      await renderWithProviders(<CourseDetailScreen courseId="course-1" catalogRepo={catalogRepo}
        bookmarkRepo={bookmarkRepo} accountIdOverride="user-1" />);
      await waitFor(() => expect(screen.getByTestId('course-primary-cta')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('course-primary-cta'));
      expect(mockPush).toHaveBeenCalledWith({ pathname: '/lesson/[id]', params: { id: 'lesson-2', courseId: 'course-1' } });
      await fireEvent.press(screen.getByLabelText('Müfredat'));
      await fireEvent.press(screen.getByTestId('lesson-row-lesson-1'));
      expect(mockPush).toHaveBeenCalledWith({ pathname: '/lesson/[id]', params: { id: 'lesson-1', courseId: 'course-1' } });
    });

    it('renders CurriculumScreen with completed/active lesson navigation', async () => {
      const getCourse = jest.fn().mockResolvedValue(ok(makeCourseDetail(true)));
      const { catalogRepo } = makeMockRepos({ getCourse });

      await renderWithProviders(
        <CurriculumScreen
          courseId="course-1"
          catalogRepo={catalogRepo}
          accountIdOverride="user-1"
        />,
      );

      await waitFor(() => {
        expect(screen.getByText('Giriş ve Karmaşıklık')).toBeTruthy();
        expect(screen.getByText('Tamamlandı')).toBeTruthy();
      });

      await fireEvent.press(screen.getByTestId('lesson-row-lesson-2'));
      expect(mockPush).toHaveBeenCalledWith({ pathname: '/lesson/[id]', params: { id: 'lesson-2', courseId: 'course-1' } });
    });
  });

  describe('5. MyLearningScreen & SavedScreen (account isolation, optimistic remove + rollback)', () => {
    it('resolves a saved lesson before navigation', async () => {
      const resolveLessonCourse = jest.fn().mockResolvedValue(ok('course-1'));
      const { catalogRepo, bookmarkRepo } = makeMockRepos({ resolveLessonCourse, listBookmarks: jest.fn().mockResolvedValue(ok([{
        id: 'bookmark-lesson', profileId: 'user-1', itemType: 'lesson', itemId: 'lesson-2', bookmarked: true, revision: 1, updatedAt: '2026-01-01',
      }])) });
      await renderWithProviders(<SavedScreen catalogRepo={catalogRepo} bookmarkRepo={bookmarkRepo} accountIdOverride="user-1" />);
      await waitFor(() => expect(screen.getByTestId('saved-item-lesson-2')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('saved-item-lesson-2'));
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: '/lesson/[id]', params: { id: 'lesson-2', courseId: 'course-1' } }));
      expect(resolveLessonCourse).toHaveBeenCalledWith('user-1', 'lesson-2');
    });
    it('loads learner progress from the repository and navigates with both identities', async () => {
      const detail = makeCourseDetail(true);
      const listLearnerCourses = jest.fn().mockResolvedValue(ok({
        items: [{ course: detail.course, progress: detail.progress!, lastLessonTitle: 'Bağlı Listeler' }],
        nextCursor: null, hasMore: false,
      }));
      const { catalogRepo } = makeMockRepos({ listLearnerCourses });
      await renderWithProviders(<MyLearningScreen catalogRepo={catalogRepo} accountIdOverride="user-1" />);
      await waitFor(() => expect(screen.getByTestId('my-learning-course-course-1')).toBeTruthy());
      expect(listLearnerCourses).toHaveBeenCalledWith('user-1', 0, false, false);
      await fireEvent.press(screen.getByTestId('my-learning-course-course-1'));
      expect(mockPush).toHaveBeenCalledWith({ pathname: '/lesson/[id]', params: { id: 'lesson-2', courseId: 'course-1' } });
    });

    it('loads enrolled courses for the home carousel', async () => {
      const detail = makeCourseDetail(true);
      const listLearnerCourses = jest.fn().mockResolvedValue(ok({
        items: [{ course: detail.course, progress: detail.progress!, lastLessonTitle: 'Bağlı Listeler' }],
        nextCursor: null, hasMore: false,
      }));
      const { catalogRepo, bookmarkRepo, profileRepo } = makeMockRepos({ listLearnerCourses });
      await renderWithProviders(<HomeScreen catalogRepo={catalogRepo} bookmarkRepo={bookmarkRepo}
        profileRepo={profileRepo} accountIdOverride="user-1" />);
      await waitFor(() => expect(screen.getByTestId('home-enrolled-course-1')).toBeTruthy());
      expect(listLearnerCourses).toHaveBeenCalledWith('user-1', 0, false, true);
      await fireEvent.press(screen.getByTestId('home-enrolled-course-1'));
      expect(mockPush).toHaveBeenCalledWith({ pathname: '/lesson/[id]', params: { id: 'lesson-2', courseId: 'course-1' } });
    });

    it('isolates MyLearning entries by account and distinguishes new enrollments from active learning', async () => {
      const { catalogRepo } = makeMockRepos();
      const entries = [
        {
          course: COURSE_1,
          lastLessonTitle: 'Bağlı Listeler',
          progress: {
            id: 'p-1',
            profileId: 'user-1',
            courseId: 'course-1',
            percent: 50,
            completedLessons: 1,
            totalLessons: 2,
            completedModules: 0,
            totalModules: 1,
            lastLessonId: 'lesson-2',
            lastActivityAt: '2026-01-11T00:00:00Z',
            completedAt: null,
          },
        },
        {
          course: COURSE_2,
          lastLessonTitle: 'Matrisler',
          progress: {
            id: 'p-2',
            profileId: 'user-2',
            courseId: 'course-2',
            percent: 100,
            completedLessons: 4,
            totalLessons: 4,
            completedModules: 1,
            totalModules: 1,
            lastLessonId: null,
            lastActivityAt: '2026-01-12T00:00:00Z',
            completedAt: '2026-01-12T00:00:00Z',
          },
        },
        {
          course: { ...COURSE_2, id: 'new-enrollment' },
          lastLessonTitle: 'İlk Ders',
          progress: {
            id: 'p-new',
            profileId: 'user-1',
            courseId: 'new-enrollment',
            percent: 0,
            completedLessons: 0,
            totalLessons: 4,
            completedModules: 0,
            totalModules: 1,
            lastLessonId: 'first-lesson',
            lastActivityAt: null,
            completedAt: null,
          },
        },
      ];

      await renderWithProviders(
        <MyLearningScreen
          catalogRepo={catalogRepo}
          accountIdOverride="user-1"
          learningEntries={entries}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('my-learning-course-course-1')).toBeTruthy();
        expect(screen.queryByTestId('my-learning-pending-badge')).toBeNull();
      });

      // Account 2's course must not appear for Account 1
      expect(screen.queryByTestId('my-learning-course-course-2')).toBeNull();
      expect(screen.queryByTestId('my-learning-course-new-enrollment')).toBeNull();

      await fireEvent.press(screen.getByText('Başlanmamış'));
      expect(screen.queryByTestId('my-learning-course-course-1')).toBeNull();
      const newCourse = screen.getByTestId('my-learning-course-new-enrollment');
      await fireEvent.press(newCourse);
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/lesson/[id]', params: { id: 'first-lesson', courseId: 'new-enrollment' },
      });

      await fireEvent.press(screen.getByText('Tamamlanan'));
      expect(screen.getByTestId('my-learning-empty-state')).toBeTruthy();
    });

    it('optimistically removes bookmark in SavedScreen and rolls back with snackbar on error', async () => {
      const initialBookmarks: readonly BookmarkItem[] = [
        {
          id: 'bm-1',
          profileId: 'user-1',
          itemType: 'course',
          itemId: 'course-1',
          bookmarked: true,
          revision: 1,
          updatedAt: '2026-01-10T00:00:00Z',
        },
      ];

      const setBookmark = jest.fn().mockResolvedValue(
        err(
          new AppError({
            code: 'NETWORK',
            messageKey: 'error.offline',
            safeMessage: 'Bağlantı yok, kayıt kaldırılamadı.',
          }),
        ),
      );

      const { catalogRepo, bookmarkRepo } = makeMockRepos({
        listBookmarks: jest.fn().mockResolvedValue(ok(initialBookmarks)),
        setBookmark,
      });

      await renderWithProviders(
        <SavedScreen
          catalogRepo={catalogRepo}
          bookmarkRepo={bookmarkRepo}
          accountIdOverride="user-1"
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('saved-item-course-1')).toBeTruthy();
      });

      await fireEvent.press(screen.getByLabelText('Kayıttan kaldır'));

      // Rolled back item still present + snackbar shown
      await waitFor(() => {
        expect(screen.getByTestId('saved-snackbar')).toBeTruthy();
        expect(screen.getByTestId('saved-item-course-1')).toBeTruthy();
      });
    });
  });
});
