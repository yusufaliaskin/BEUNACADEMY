import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { PublicCatalogCourseDetail, PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import type { LocalCurriculumDto, LocalCurriculumPort } from '@/features/learning/data/localCurriculumService';
import { CurriculumScreen } from '@/features/courses/ui/CurriculumScreen';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { ThemeProvider } from '@/providers/ThemeProvider';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));
jest.mock('react-native-reanimated', () => {
  const View = jest.requireActual('react-native').View;
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (component: unknown) => component },
    useSharedValue: (value: unknown) => ({ value, get: () => value, set: jest.fn(), addListener: jest.fn(), removeListener: jest.fn(), modify: jest.fn() }),
    useAnimatedStyle: () => ({}),
    withSpring: (value: unknown) => value,
    withTiming: (value: unknown) => value,
    cancelAnimation: jest.fn(),
    FadeIn: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
    FadeInRight: { duration: () => ({}) },
    LinearTransition: { duration: () => ({}) },
    useReducedMotion: () => false,
    Easing: {
      out: (fn: (t: number) => number) => fn,
      in: (fn: (t: number) => number) => fn,
      quad: (t: number) => t,
      cubic: (t: number) => t,
    },
  };
});

const COURSE_ID = 'course-beun-python-101';

const curriculum: LocalCurriculumDto = {
  course: {
    id: COURSE_ID,
    slug: 'python-temelleri',
    title: 'Python Temelleri',
    subtitle: 'Sıfırdan Python',
    description: 'Python öğrenin.',
    coverKey: null,
    difficulty: 'beginner',
    language: 'tr',
    estimatedMinutes: 120,
    category: { name: 'Yazılım', slug: 'yazilim' },
  },
  enrollment: { id: 'enr-1', courseId: COURSE_ID, status: 'active', enrolledAt: '2026-11-01T10:00:00Z', completedAt: null },
  modules: [
    {
      id: 'module-1',
      title: 'Başlangıç',
      description: null,
      position: 1,
      lessons: [
        {
          id: 'lesson-1',
          moduleId: 'module-1',
          title: 'Değişkenler',
          position: 1,
          completed: true,
          completedPercent: 100,
          revision: 1,
          startedAt: '2026-11-01T10:00:00Z',
          completedAt: '2026-11-01T10:10:00Z',
          updatedAt: '2026-11-01T10:10:00Z',
        },
        {
          id: 'lesson-2',
          moduleId: 'module-1',
          title: 'Modül Değerlendirmesi',
          position: 2,
          completed: false,
          completedPercent: 0,
          revision: 0,
          startedAt: null,
          completedAt: null,
          updatedAt: null,
        },
      ],
    },
  ],
  progress: {
    percent: 50,
    completedLessons: 1,
    totalLessons: 2,
    completedModules: 0,
    totalModules: 1,
    lastLessonId: 'lesson-2',
    lastActivityAt: '2026-11-01T10:10:00Z',
    completedAt: null,
  },
  completedLessonIds: ['lesson-1'],
  lastLesson: { id: 'lesson-2', title: 'Modül Değerlendirmesi', moduleId: 'module-1', moduleTitle: 'Başlangıç', position: 2 },
};

const publicCourse: PublicCatalogCourseDetail = {
  id: COURSE_ID,
  slug: 'python-temelleri',
  title: 'Python Temelleri',
  subtitle: null,
  description: null,
  coverKey: null,
  difficulty: 'beginner',
  language: 'tr',
  estimatedMinutes: 120,
  category: null,
  modules: [],
};

function renderScreen(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 44, left: 0, right: 0, bottom: 34 } }}>
      <ThemeProvider>
        <AuthGateProvider initialStatus="authenticated" initialSession={{ user: { id: 'student-1', email: 'ogrenci@beun.edu.tr', emailConfirmedAt: '2026-11-01T10:00:00Z' }, expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600, isOfflineCached: false }}>
          <QueryClientProvider client={client}>{ui}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

function makeCurriculumPort(result: Result<LocalCurriculumDto> = ok(curriculum)): LocalCurriculumPort {
  return { getCurriculum: jest.fn(async () => result) };
}

describe('curriculum screen over the local authority', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockBack.mockClear();
  });

  it('renders modules, completion and the active lesson from LocalCurriculumService', async () => {
    const localCurriculum = makeCurriculumPort();
    const view = await renderScreen(<CurriculumScreen courseId={COURSE_ID} localCurriculum={localCurriculum} publicCatalogRepo={null} accountIdOverride="student-1" />);

    expect(await view.findByTestId('local-curriculum-list')).toBeTruthy();
    expect(localCurriculum.getCurriculum).toHaveBeenCalledWith(COURSE_ID);
    expect(view.getByText('Python Temelleri')).toBeTruthy();
    expect(view.getByText('Başlangıç')).toBeTruthy();
    expect(view.getByText('1. Değişkenler')).toBeTruthy();
    expect(view.getByText('2. Modül Değerlendirmesi')).toBeTruthy();
    expect(view.getByText('Tamamlandı')).toBeTruthy();
    expect(view.getByText('Devam ediyor')).toBeTruthy();
    expect(view.getByTestId('curriculum-progress-summary')).toHaveTextContent('1 / 2 ders tamamlandı');
    expect(view.getByTestId('curriculum-last-lesson')).toHaveTextContent('Kaldığınız ders: Modül Değerlendirmesi');

    await fireEvent.press(view.getByTestId('lesson-row-lesson-2'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/lesson/[id]', params: { id: 'lesson-2', courseId: COURSE_ID } });
  });

  it('shows the enrollment error state returned by the local service', async () => {
    const localCurriculum = makeCurriculumPort(err(new AppError({
      code: 'FORBIDDEN',
      messageKey: 'curriculum.enrollmentRequired',
      safeMessage: 'Müfredatı açmak için bu kursa kayıtlı olmanız gerekir.',
      retryable: false,
    })));
    const view = await renderScreen(<CurriculumScreen courseId={COURSE_ID} localCurriculum={localCurriculum} publicCatalogRepo={null} accountIdOverride="student-1" />);

    expect(await view.findByText('Müfredatı açmak için bu kursa kayıtlı olmanız gerekir.')).toBeTruthy();
    expect(view.getByTestId('curriculum-error-state')).toBeTruthy();
    expect(view.queryByTestId('local-curriculum-list')).toBeNull();
  });

  it('keeps guests behind the sign-in gate without calling the local service', async () => {
    const localCurriculum = makeCurriculumPort();
    const view = await renderScreen(<CurriculumScreen courseId={COURSE_ID} localCurriculum={localCurriculum} publicCatalogRepo={null} accountIdOverride={null} />);

    expect(await view.findByTestId('curriculum-guest-state')).toBeTruthy();
    expect(view.getByText('Giriş Yap')).toBeTruthy();
    expect(localCurriculum.getCurriculum).not.toHaveBeenCalled();
  });

  it('resolves a legacy slug deep link to the local course id', async () => {
    const localCurriculum: LocalCurriculumPort = {
      getCurriculum: jest.fn(async (id: string) => id === 'python-temelleri'
        ? err(new AppError({ code: 'FORBIDDEN', messageKey: 'curriculum.enrollmentRequired', safeMessage: 'Müfredatı açmak için bu kursa kayıtlı olmanız gerekir.', retryable: false }))
        : ok(curriculum)),
    };
    const publicCatalog: PublicCatalogRepository = {
      listCategories: jest.fn(async () => ok([])),
      listCourses: jest.fn(async () => ok({ items: [], nextCursor: null, hasMore: false })),
      getCourse: jest.fn(async () => ok(publicCourse)),
    };
    const view = await renderScreen(<CurriculumScreen courseId="python-temelleri" localCurriculum={localCurriculum} publicCatalogRepo={publicCatalog} accountIdOverride="student-1" />);

    expect(await view.findByTestId('local-curriculum-list')).toBeTruthy();
    await waitFor(() => expect(localCurriculum.getCurriculum).toHaveBeenCalledWith(COURSE_ID));
    expect(publicCatalog.getCourse).toHaveBeenCalledWith('python-temelleri');
  });
});