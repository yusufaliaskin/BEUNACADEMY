import React from 'react';
import { AppState, Button as NativeButton, Linking, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok } from '@/contracts/errors';
import type {
  AuthSession,
  CompleteLessonOutcome,
  CourseSummary,
  LearningNote,
  LessonBlock,
  LessonDetail,
  PublicQuestionDto,
  QuizDetailDto,
  QuizDraft,
  SubmitQuizOutcome,
  VideoCheckpoint,
} from '@/contracts/models';
import type {
  AssessmentRepository,
  LearningRepository,
} from '@/contracts/repositories';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { computeQuizRequestHash, seededShuffle } from '@/features/assessment/domain/canonicalHash';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { ThemeProvider } from '@/providers/ThemeProvider';

import { LessonBlockRenderer, type ExtendedLessonBlock } from '@/features/learning/ui/LessonBlockRenderer';
import { LessonNotesSheet } from '@/features/learning/ui/LessonNotesSheet';
import { LessonScreen } from '@/features/learning/ui/LessonScreen';
import { LessonVideoPlayer } from '@/features/media/ui/LessonVideoPlayer';
import { MiniVideoPlayer } from '@/features/media/ui/MiniVideoPlayer';
import {
  BooleanQuestion,
  FillBlankQuestion,
  ImageQuestion,
  MatchingQuestion,
  MultipleChoiceQuestion,
  OrderingQuestion,
  SingleChoiceQuestion,
} from '@/features/assessment/ui/questions';
import { QuizScreen } from '@/features/assessment/ui/QuizScreen';
import { QuizResultScreen } from '@/features/assessment/ui/QuizResultScreen';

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
  useLocalSearchParams: () => ({}),
}));

jest.mock('react-native-reanimated', () => {
  const actualView = jest.requireActual<typeof import('react-native')>('react-native').View;
  return {
    __esModule: true,
    default: {
      View: actualView,
      createAnimatedComponent: (Comp: React.ComponentType<unknown>) => Comp,
    },
    useSharedValue: (initial: number) => ({
      value: initial,
      get: () => initial,
      set: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      modify: jest.fn(),
    }),
    useAnimatedStyle: (updater: () => Record<string, unknown>) => updater(),
    useReducedMotion: () => false,
    withSpring: (toValue: number) => toValue,
    withTiming: (toValue: number) => toValue,
    cancelAnimation: jest.fn(),
    FadeIn: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
    FadeInRight: { duration: () => ({}) },
    FadeInLeft: { duration: () => ({}) },
    FadeOutLeft: { duration: () => ({}) },
    FadeOutRight: { duration: () => ({}) },
    LinearTransition: { duration: () => ({}) },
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
    Easing: {
      out: (fn: (t: number) => number) => fn,
      in: (fn: (t: number) => number) => fn,
      quad: (t: number) => t,
      cubic: (t: number) => t,
    },
  };
});

jest.mock('react-native-gesture-handler', () => {
  const actualView = jest.requireActual<typeof import('react-native')>('react-native').View;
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
    GestureHandlerRootView: actualView,
    GestureDetector: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    Gesture: {
      Pan: createChainableGesture,
      Tap: createChainableGesture,
    },
  };
});

type PlayerListener = (payload: Record<string, unknown>) => void;

interface MockPlayerInstance {
  source: unknown;
  playing: boolean;
  muted: boolean;
  currentTime: number;
  duration: number;
  status: string;
  timeUpdateEventInterval: number;
  audioMixingMode: string;
  play: jest.Mock;
  pause: jest.Mock;
  replay: jest.Mock;
  seekBy: jest.Mock;
  replaceAsync: jest.Mock;
  release: jest.Mock;
  addListener: jest.Mock;
  emit: (event: string, payload?: Record<string, unknown>) => void;
}

const mockPlayers: MockPlayerInstance[] = [];
const mockEnterFullscreen = jest.fn().mockResolvedValue(undefined);
const mockExitFullscreen = jest.fn().mockResolvedValue(undefined);

jest.mock('expo-video', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');

  const createMockPlayer = (source: unknown): MockPlayerInstance => {
    const listeners = new Map<string, Set<PlayerListener>>();
    const player: MockPlayerInstance = {
      source,
      playing: false,
      muted: false,
      currentTime: 0,
      duration: 120,
      status: 'readyToPlay',
      timeUpdateEventInterval: 0,
      audioMixingMode: 'auto',
      play: jest.fn(() => {
        player.playing = true;
        player.emit('playingChange', { isPlaying: true, oldIsPlaying: false });
      }),
      pause: jest.fn(() => {
        player.playing = false;
        player.emit('playingChange', { isPlaying: false, oldIsPlaying: true });
      }),
      replay: jest.fn(() => {
        player.currentTime = 0;
        player.playing = true;
      }),
      seekBy: jest.fn((sec: number) => {
        player.currentTime = Math.max(0, player.currentTime + sec);
      }),
      replaceAsync: jest.fn().mockResolvedValue(undefined),
      release: jest.fn(),
      addListener: jest.fn((event: string, cb: PlayerListener) => {
        const set = listeners.get(event) ?? new Set();
        set.add(cb);
        listeners.set(event, set);
        return {
          remove: () => {
            set.delete(cb);
          },
        };
      }),
      emit: (event: string, payload: Record<string, unknown> = {}) => {
        const set = listeners.get(event);
        if (!set) return;
        for (const cb of set) {
          cb(payload);
        }
      },
    };
    return player;
  };

  class MockVideoView extends ReactActual.Component<{ testID?: string }> {
    enterFullscreen = mockEnterFullscreen;
    exitFullscreen = mockExitFullscreen;
    render() {
      return <View testID={this.props.testID ?? 'expo-video-view'} />;
    }
  }

  return {
    useVideoPlayer: (source: unknown, setup?: (player: MockPlayerInstance) => void) => {
      const playerRef = ReactActual.useRef<MockPlayerInstance | null>(null);
      if (!playerRef.current) {
        const instance = createMockPlayer(source);
        setup?.(instance);
        mockPlayers.push(instance);
        playerRef.current = instance;
      }
      return playerRef.current;
    },
    VideoView: MockVideoView,
  };
});

async function renderWithProviders(ui: React.ReactElement, reduceMotion = false) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });

  const session: AuthSession = {
    user: {
      id: 'user-1',
      email: 'ogrenci@beun.edu.tr',
      emailConfirmedAt: '2026-11-01T10:00:00Z',
    },
    expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
    isOfflineCached: false,
  };

  return await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ThemeProvider initialPreference="light" initialReduceMotion={reduceMotion}>
        <AuthGateProvider initialStatus="authenticated" initialSession={session}>
          <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

const sampleCourse: CourseSummary = {
  id: 'course-1',
  slug: 'react-native-temelleri',
  categoryId: 'cat-1',
  category: { id: 'cat-1', slug: 'mobil', name: 'Mobil Geliştirme', accent: '#00AEC7' },
  title: 'React Native Temelleri',
  subtitle: 'Expo ile modern mobil geliştirme',
  description: null,
  coverKey: null,
  coverUrl: null,
  difficulty: 'beginner',
  language: 'tr',
  estimatedMinutes: 60,
  skills: ['React Native'],
  published: true,
  contentVersion: 1,
  moduleCount: 1,
  lessonCount: 3,
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: '2026-11-01T10:00:00Z',
};

function createSampleLessonDetail(overrides?: Partial<LessonDetail>): LessonDetail {
  return {
    course: sampleCourse,
    module: {
      id: 'mod-1',
      courseId: 'course-1',
      name: 'Modül 1: Giriş',
      description: null,
      position: 1,
      completionRequirement: 'all',
    },
    lesson: {
      id: 'lesson-1',
      moduleId: 'mod-1',
      title: 'Bileşen Mimarisi',
      type: 'reading',
      estimatedMinutes: 12,
      objective: 'Temel bileşen yaşam döngüsünü kavramak.',
      blocksVersion: 1,
      completionRule: 'view',
      preview: false,
      position: 1,
      xpReward: 25,
    },
    blocks: [
      { id: 'b1', lessonId: 'lesson-1', position: 1, type: 'heading', level: 2, text: 'Giriş Başlığı' },
      { id: 'b2', lessonId: 'lesson-1', position: 2, type: 'paragraph', text: 'Okunabilir ders paragrafı.' },
      {
        id: 'b3',
        lessonId: 'lesson-1',
        position: 3,
        type: 'code',
        language: 'tsx',
        filename: 'App.tsx',
        code: 'export const Hello = () => <Text>Merhaba</Text>;',
      },
      {
        id: 'b4',
        lessonId: 'lesson-1',
        position: 4,
        type: 'steps',
        steps: [{ title: 'Adım 1', description: 'Projeyi kurun' }],
      },
      {
        id: 'b5',
        lessonId: 'lesson-1',
        position: 5,
        type: 'unknown',
        rawType: 'interactive_3d',
      },
    ],
    assets: [],
    progress: {
      id: 'prog-1',
      profileId: 'user-1',
      lessonId: 'lesson-1',
      courseId: 'course-1',
      status: 'not_started',
      progressPercent: 0,
      positionSeconds: 0,
      revision: 0,
      startedAt: null,
      completedAt: null,
    },
    enrollment: {
      id: 'enr-1',
      profileId: 'user-1',
      courseId: 'course-1',
      enrolledAt: '2026-11-01T10:00:00Z',
      completedAt: null,
    },
    quiz: null,
    previousLesson: null,
    nextLesson: { id: 'lesson-2', title: 'Durum Yönetimi' },
    ...overrides,
  };
}

function createMockLearningRepo(overrides?: Partial<LearningRepository>): LearningRepository {
  return {
    enroll: jest.fn(),
    markLessonStarted: jest.fn().mockResolvedValue(ok(undefined)),
    completeLesson: jest.fn().mockResolvedValue(
      ok<CompleteLessonOutcome>({
        courseProgress: {
          id: 'cp-1',
          profileId: 'user-1',
          courseId: 'course-1',
          percent: 33,
          completedLessons: 1,
          totalLessons: 3,
          completedModules: 0,
          totalModules: 1,
          lastLessonId: 'lesson-1',
          lastActivityAt: '2026-11-26T10:00:00Z',
          completedAt: null,
        },
        xpAwarded: 25,
        courseXpAwarded: 0,
        alreadyCompleted: false,
        currentStreak: 2,
      }),
    ),
    saveVideoPosition: jest.fn().mockImplementation(async (input) =>
      ok<VideoCheckpoint>({
        lessonId: input.lessonId,
        positionSeconds: input.positionSeconds,
        revision: input.revision,
        updatedAt: '2026-11-26T10:00:00Z',
      }),
    ),
    listNotes: jest.fn().mockResolvedValue(ok<readonly LearningNote[]>([])),
    saveNote: jest.fn().mockImplementation(async (input) =>
      ok<LearningNote>({
        id: input.noteId ?? 'note-1',
        profileId: 'user-1',
        lessonId: input.lessonId,
        body: input.body,
        revision: input.expectedRevision + 1,
        deletedAt: null,
        createdAt: '2026-11-26T10:00:00Z',
        updatedAt: '2026-11-26T10:00:00Z',
      }),
    ),
    deleteNote: jest.fn().mockResolvedValue(ok(undefined)),
    recordStudyMinutes: jest.fn(),
    ...overrides,
  };
}

function createMockCatalogRepo(lessonDetail: LessonDetail): SupabaseCatalogRepository {
  return {
    getLesson: jest.fn().mockResolvedValue(ok(lessonDetail)),
  } as unknown as SupabaseCatalogRepository;
}

const sevenTypeQuestions: readonly PublicQuestionDto[] = [
  {
    id: 'q-single',
    quizId: 'quiz-1',
    quizVersion: 1,
    type: 'single',
    prompt: 'Tek seçim sorusu hangisidir?',
    points: 10,
    position: 1,
    options: [
      { id: 's-1', questionId: 'q-single', label: 'Seçenek A', position: 1 },
      { id: 's-2', questionId: 'q-single', label: 'Seçenek B', position: 2 },
    ],
  },
  {
    id: 'q-multiple',
    quizId: 'quiz-1',
    quizVersion: 1,
    type: 'multiple',
    prompt: 'Çoklu seçim sorusu',
    points: 10,
    position: 2,
    minSelections: 1,
    maxSelections: 2,
    options: [
      { id: 'm-1', questionId: 'q-multiple', label: 'Doğru 1', position: 1 },
      { id: 'm-2', questionId: 'q-multiple', label: 'Doğru 2', position: 2 },
      { id: 'm-3', questionId: 'q-multiple', label: 'Yanlış 3', position: 3 },
    ],
  },
  {
    id: 'q-boolean',
    quizId: 'quiz-1',
    quizVersion: 1,
    type: 'boolean',
    prompt: 'Expo Router dosya tabanlıdır.',
    points: 10,
    position: 3,
    options: [
      { id: 'b-true', questionId: 'q-boolean', label: 'Doğru', position: 1 },
      { id: 'b-false', questionId: 'q-boolean', label: 'Yanlış', position: 2 },
    ],
  },
  {
    id: 'q-fill',
    quizId: 'quiz-1',
    quizVersion: 1,
    type: 'fill',
    prompt: 'Türkçe boşluk doldurma sorusu',
    points: 10,
    position: 4,
    placeholder: 'Kavramı yazın',
    maxLength: 60,
    caseSensitive: false,
    normalizationPolicyVersion: 'tr-nfc-v1',
  },
  {
    id: 'q-ordering',
    quizId: 'quiz-1',
    quizVersion: 1,
    type: 'ordering',
    prompt: 'Adımları doğru sıraya dizin',
    points: 10,
    position: 5,
    items: [
      { id: 'o-1', questionId: 'q-ordering', label: 'İlk Adım', position: 1 },
      { id: 'o-2', questionId: 'q-ordering', label: 'İkinci Adım', position: 2 },
      { id: 'o-3', questionId: 'q-ordering', label: 'Üçüncü Adım', position: 3 },
    ],
  },
  {
    id: 'q-matching',
    quizId: 'quiz-1',
    quizVersion: 1,
    type: 'matching',
    prompt: 'Kavramları eşleştirin',
    points: 10,
    position: 6,
    prompts: [
      { id: 'p-1', questionId: 'q-matching', label: 'React', position: 1 },
      { id: 'p-2', questionId: 'q-matching', label: 'SQLite', position: 2 },
    ],
    targetLabels: ['Arayüz Kütüphanesi', 'Yerel Veritabanı'],
  },
  {
    id: 'q-image',
    quizId: 'quiz-1',
    quizVersion: 1,
    type: 'image',
    prompt: 'Görsel üzerinde doğru bölgeyi seçin',
    points: 10,
    position: 7,
    imageUrl: 'https://cdn.beun.edu.tr/diagrams/arch.png',
    imageAlt: 'Uygulama mimari diyagramı',
    aspectRatio: 16 / 9,
    selectionMode: 'region',
    regions: [
      { regionId: 'reg-ui', label: 'UI Katmanı', shape: 'rect', xNorm: 0.1, yNorm: 0.1, widthNorm: 0.3, heightNorm: 0.3 },
      { regionId: 'reg-db', label: 'Veri Katmanı', shape: 'circle', xNorm: 0.6, yNorm: 0.5, widthNorm: 0.25, heightNorm: 0.25 },
    ],
  },
];

const sampleQuizDetail: QuizDetailDto = {
  quiz: {
    id: 'quiz-1',
    lessonId: 'lesson-1',
    courseId: 'course-1',
    title: 'Modül 1 Değerlendirme',
    description: 'Temel kavramlar testi',
    version: 1,
    questionCount: 7,
    timeLimitSeconds: null,
    passPercent: 70,
    xpReward: 50,
    position: 1,
  },
  questions: sevenTypeQuestions,
};

function createMockAssessmentRepo(
  quizDetail: QuizDetailDto = sampleQuizDetail,
  overrides?: Partial<AssessmentRepository>,
): AssessmentRepository {
  let savedDraft: QuizDraft | null = null;
  return {
    getQuiz: jest.fn().mockResolvedValue(ok(quizDetail)),
    loadDraft: jest.fn(async () => ok(savedDraft)),
    saveDraft: jest.fn(async (draft: QuizDraft) => {
      savedDraft = draft;
      return ok(draft);
    }),
    clearDraft: jest.fn(async () => {
      savedDraft = null;
      return ok(undefined);
    }),
    submitQuiz: jest.fn().mockResolvedValue(
      ok<SubmitQuizOutcome>({
        status: 'VERIFIED',
        receipt: {
          attemptId: 'srv-att-1',
          clientAttemptId: 'att-1',
          accountId: 'user-1',
          quizId: quizDetail.quiz.id,
          quizVersion: quizDetail.quiz.version,
          requestHash: 'hash-1',
          score: 70,
          maxScore: 70,
          percent: 100,
          passPercent: 70,
          passed: true,
          xpAwarded: 50,
          lessonCompleted: true,
          verifiedAt: '2026-11-26T10:05:00Z',
          outcomes: [],
        },
      }),
    ),
    readReceipt: jest.fn().mockResolvedValue(ok(null)),
    ...overrides,
  };
}

describe('F4 — Ders Okuyucu, Video/Notlar ve 7 Quiz Tipi UI', () => {
  let appStateSpy: jest.SpyInstance;
  const appStateListeners: ((state: AppStateStatus) => void)[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    mockPlayers.length = 0;
    appStateListeners.length = 0;
    appStateSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, listener) => {
        appStateListeners.push(listener);
        return { remove: jest.fn() };
      });
  });

  afterEach(() => {
    appStateSpy.mockRestore();
  });

  describe('1. Ders Okuyucu & Blok Renderer & Güvenli URI', () => {
    it('renders header, module, objective when present, and all block types including unknown fallback', async () => {
      const detail = createSampleLessonDetail();
      const learningRepo = createMockLearningRepo();
      const catalogRepo = createMockCatalogRepo(detail);

      await renderWithProviders(
        <LessonScreen
          courseId="course-1"
          lessonId="lesson-1"
          catalogRepo={catalogRepo}
          learningRepo={learningRepo}
        />,
      );

      await waitFor(() => {
        expect(screen.getAllByText('Bileşen Mimarisi').length).toBeGreaterThan(0);
      });
      expect(screen.getAllByText('Modül 1: Giriş').length).toBeGreaterThan(0);
      expect(screen.getByText('Temel bileşen yaşam döngüsünü kavramak.')).toBeTruthy();
      expect(screen.getByText('Giriş Başlığı')).toBeTruthy();
      expect(screen.getByText('Okunabilir ders paragrafı.')).toBeTruthy();
      expect(screen.getByText('App.tsx')).toBeTruthy();
      expect(screen.getByText('Adım 1')).toBeTruthy();
      expect(screen.getByTestId('lesson-block-unknown-b5')).toBeTruthy();
    }, 15_000);

    it('hides objective block when objective is null and handles code copy feedback', async () => {
      const detail = createSampleLessonDetail({
        lesson: { ...createSampleLessonDetail().lesson, objective: null },
      });
      const onCopyCode = jest.fn();

      await renderWithProviders(
        <LessonScreen
          courseId="course-1"
          lessonId="lesson-1"
          catalogRepo={createMockCatalogRepo(detail)}
          learningRepo={createMockLearningRepo()}
          onCopyCode={onCopyCode}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('code-copy-b3')).toBeTruthy();
      });
      expect(screen.queryByTestId('lesson-objective-card')).toBeNull();
      await fireEvent.press(screen.getByTestId('code-copy-b3'));
      expect(onCopyCode).toHaveBeenCalledWith('export const Hello = () => <Text>Merhaba</Text>;');
      await waitFor(() => {
        expect(screen.getByText('Kopyalandı')).toBeTruthy();
      });
    });

    it('blocks unsafe javascript:/data: URIs in image, video, and resource blocks', async () => {
      const blocks: ExtendedLessonBlock[] = [
        {
          id: 'img-bad',
          lessonId: 'lesson-1',
          position: 1,
          type: 'image',
          src: 'javascript:alert(1)',
          alt: 'Güvensiz Görsel',
          caption: null,
        },
        {
          id: 'vid-bad',
          lessonId: 'lesson-1',
          position: 2,
          type: 'video',
          provider: 'native',
          videoId: null,
          uri: 'data:text/html,<script>alert(1)</script>',
          caption: 'Video',
        },
        {
          id: 'res-bad',
          lessonId: 'lesson-1',
          position: 3,
          type: 'resource',
          title: 'Kötü Kaynak',
          uri: '//evil.example.com/payload',
        },
        {
          id: 'res-good',
          lessonId: 'lesson-1',
          position: 4,
          type: 'resource',
          title: 'Resmi Doküman',
          uri: 'https://docs.expo.dev',
        },
      ];

      await renderWithProviders(
        <>
          {blocks.map((block) => (
            <LessonBlockRenderer key={block.id} block={block as LessonBlock} />
          ))}
        </>,
      );

      expect(screen.getByTestId('unsafe-media-fallback-img-bad')).toBeTruthy();
      expect(screen.getByTestId('unsafe-media-fallback-vid-bad')).toBeTruthy();
      expect(screen.getByTestId('unsafe-resource-fallback-res-bad')).toBeTruthy();
      expect(screen.getByTestId('resource-open-res-good')).toBeTruthy();
    });

    it('does not claim copying succeeded when the clipboard rejects', async () => {
      const detail = createSampleLessonDetail();
      await renderWithProviders(<LessonScreen courseId="course-1" lessonId="lesson-1"
        lessonDetailOverride={detail} catalogRepo={createMockCatalogRepo(detail)}
        learningRepo={createMockLearningRepo()} onCopyCode={jest.fn().mockRejectedValue(new Error('denied'))} />);
      await fireEvent.press(screen.getByTestId('code-copy-b3'));
      await waitFor(() => expect(screen.getByText('Kod kopyalanamadı.')).toBeTruthy());
      expect(screen.queryByText('Kopyalandı')).toBeNull();
    });

    it('reports unavailable clipboard when no copy adapter exists', async () => {
      const detail = createSampleLessonDetail();
      await renderWithProviders(<LessonScreen courseId="course-1" lessonId="lesson-1"
        lessonDetailOverride={detail} catalogRepo={createMockCatalogRepo(detail)}
        learningRepo={createMockLearningRepo()} />);
      await fireEvent.press(screen.getByTestId('code-copy-b3'));
      await waitFor(() => expect(screen.getByText('Kod kopyalanamadı.')).toBeTruthy());
      expect(screen.queryByText('Kopyalandı')).toBeNull();
    });

    it('reports unavailable storage keys and failed external links', async () => {
      const open = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('denied'));
      try {
        await renderWithProviders(<>
          <LessonBlockRenderer block={{ id: 'relative', lessonId: 'lesson-1', position: 1, type: 'resource', title: 'Dosya', uri: 'folder/file.pdf' }} />
          <LessonBlockRenderer block={{ id: 'remote', lessonId: 'lesson-1', position: 2, type: 'resource', title: 'Bağlantı', uri: 'https://example.org' }} />
        </>);
        expect(screen.getByText('Kaynak bağlantısı kullanılamıyor.')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('resource-open-remote'));
        await waitFor(() => expect(screen.getByText('Kaynak açılamadı.')).toBeTruthy());
      } finally { open.mockRestore(); }
    });

    it('prevents fake completion when completionRule is quiz_pass and navigates to quiz instead', async () => {
      const detail = createSampleLessonDetail({
        lesson: { ...createSampleLessonDetail().lesson, completionRule: 'quiz_pass' },
        quiz: sampleQuizDetail.quiz,
      });
      const learningRepo = createMockLearningRepo();

      await renderWithProviders(
        <LessonScreen
          courseId="course-1"
          lessonId="lesson-1"
          catalogRepo={createMockCatalogRepo(detail)}
          learningRepo={learningRepo}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('lesson-complete-or-quiz-btn')).toBeTruthy();
      });

      await fireEvent.press(screen.getByTestId('lesson-complete-or-quiz-btn'));

      expect(learningRepo.completeLesson).not.toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/quiz/[id]',
        params: { id: 'quiz-1', courseId: 'course-1', lessonId: 'lesson-1', nextLessonId: 'lesson-2' },
      });
    });

    it('calls completeLesson only when completionRule is view', async () => {
      const detail = createSampleLessonDetail({
        lesson: { ...createSampleLessonDetail().lesson, completionRule: 'view' },
      });
      const learningRepo = createMockLearningRepo();

      await renderWithProviders(
        <LessonScreen
          courseId="course-1"
          lessonId="lesson-1"
          catalogRepo={createMockCatalogRepo(detail)}
          learningRepo={learningRepo}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('lesson-complete-or-quiz-btn')).toBeTruthy();
      });

      await fireEvent.press(screen.getByTestId('lesson-complete-or-quiz-btn'));

      await waitFor(() => {
        expect(learningRepo.completeLesson).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('2. Ders Notları Paneli (Unsaved Back Guard & Offline Pending)', () => {
    it('warns on close with unsaved draft and discards only after confirmation', async () => {
      const learningRepo = createMockLearningRepo();
      const onClose = jest.fn();

      await renderWithProviders(
        <LessonNotesSheet
          visible
          lessonId="lesson-1"
          learningRepo={learningRepo}
          onClose={onClose}
        />,
      );

      await waitFor(() => {
        expect(screen.getByText('Henüz notunuz yok')).toBeTruthy();
      });

      const input = screen.getByTestId('notes-editor-input');
      await fireEvent.changeText(input, 'Kaydedilmemiş önemli ders notu');

      await fireEvent.press(screen.getByTestId('notes-close-guard-trigger'));
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByTestId('notes-unsaved-dialog')).toBeTruthy();

      await fireEvent.press(screen.getByText('Kaydetmeden Çık'));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('shows offline pending badge when saveNote queues offline (PENDING / NETWORK)', async () => {
      const learningRepo = createMockLearningRepo({
        saveNote: jest.fn().mockResolvedValue(
          err(
            new AppError({
              code: 'PENDING',
              messageKey: 'learning.noteQueuedOffline',
              safeMessage: 'Not cihazda saklandı, bağlantı kurulunca senkronize edilecek.',
              retryable: true,
              causeCode: 'OFFLINE_QUEUED',
            }),
          ),
        ),
      });

      await renderWithProviders(
        <LessonNotesSheet
          visible
          lessonId="lesson-1"
          learningRepo={learningRepo}
          onClose={jest.fn()}
        />,
      );

      await waitFor(() => {
        expect(screen.getByText('Henüz notunuz yok')).toBeTruthy();
      });

      await fireEvent.changeText(
        screen.getByTestId('notes-editor-input'),
        'Çevrimdışı Türkçe not: ığüşöç',
      );
      await fireEvent.press(screen.getByTestId('notes-save-btn'));

      await waitFor(() => {
        expect(screen.getByText('Cihazda saklandı · Senkronizasyon bekliyor')).toBeTruthy();
      });
    });
  });

  describe('3. Video Player & Mini-Player Lifecycle', () => {
    it('supports play/pause, seek, app background pause + checkpoint flush, and unmount release without completing lesson', async () => {
      const learningRepo = createMockLearningRepo();

      const { unmount } = await renderWithProviders(
        <LessonVideoPlayer
          lessonId="lesson-1"
          uri="https://cdn.beun.edu.tr/videos/intro.mp4"
          learningRepo={learningRepo}
          initialPositionSeconds={15}
          title="Giriş Videosu"
        />,
      );

      expect(mockPlayers).toHaveLength(1);
      const player = mockPlayers[0]!;
      expect(player.currentTime).toBe(15);

      await fireEvent.press(screen.getByTestId('video-play-pause-btn'));
      expect(player.play).toHaveBeenCalledTimes(1);

      await fireEvent.press(screen.getByTestId('video-seek-forward-btn'));
      expect(player.currentTime).toBe(25);
      await waitFor(() => {
        expect(learningRepo.saveVideoPosition).toHaveBeenCalledWith(
          expect.objectContaining({ lessonId: 'lesson-1', positionSeconds: 25 }),
        );
      });

      await act(async () => {
        for (const listener of appStateListeners) {
          listener('background');
        }
      });
      expect(player.pause).toHaveBeenCalled();

      await act(async () => {
        player.emit('playToEnd');
      });
      expect(learningRepo.completeLesson).not.toHaveBeenCalled();

      await unmount();
      expect(player.release).toHaveBeenCalled();
    });

    it('renders source error retry and MiniVideoPlayer expand/dismiss actions', async () => {
      const learningRepo = createMockLearningRepo();
      const onExpand = jest.fn();
      const onDismiss = jest.fn();

      await renderWithProviders(
        <>
          <LessonVideoPlayer
            lessonId="lesson-1"
            uri="https://cdn.beun.edu.tr/videos/broken.mp4"
            learningRepo={learningRepo}
          />
          <MiniVideoPlayer
            visible
            title="Mini Ders Videosu"
            isPlaying
            onTogglePlay={jest.fn()}
            onExpand={onExpand}
            onDismiss={onDismiss}
          />
        </>,
      );

      const player = mockPlayers[0]!;
      await act(async () => {
        player.emit('statusChange', { status: 'error', error: { message: 'Bağlantı hatası' } });
      });

      expect(screen.getByTestId('video-error-retry-btn')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('video-error-retry-btn'));
      expect(player.replaceAsync).toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId('mini-video-expand-btn'));
      expect(onExpand).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByTestId('mini-video-dismiss-btn'));
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });
  });

  describe('4. 7 Quiz Tipi Bileşenleri & Erişilebilir Alternatifler', () => {
    it('renders SingleChoice, MultipleChoice (with unselect), and Boolean questions', async () => {
      const onSingle = jest.fn();
      const onMulti = jest.fn();
      const onBool = jest.fn();

      await renderWithProviders(
        <>
          <SingleChoiceQuestion
            question={sevenTypeQuestions[0] as Extract<PublicQuestionDto, { type: 'single' }>}
            value={undefined}
            onChange={onSingle}
          />
          <MultipleChoiceQuestion
            question={sevenTypeQuestions[1] as Extract<PublicQuestionDto, { type: 'multiple' }>}
            value={{ type: 'multiple', selectedOptionIds: ['m-1'] }}
            onChange={onMulti}
          />
          <BooleanQuestion
            question={sevenTypeQuestions[2] as Extract<PublicQuestionDto, { type: 'boolean' }>}
            value={undefined}
            onChange={onBool}
          />
        </>,
        true,
      );

      await fireEvent.press(screen.getByTestId('single-option-s-2'));
      expect(onSingle).toHaveBeenCalledWith({ type: 'single', selectedOptionId: 's-2' });

      await fireEvent.press(screen.getByTestId('multi-option-m-2'));
      expect(onMulti).toHaveBeenCalledWith({ type: 'multiple', selectedOptionIds: ['m-1', 'm-2'] });

      await fireEvent.press(screen.getByTestId('multi-option-m-1'));
      expect(onMulti).toHaveBeenCalledWith({ type: 'multiple', selectedOptionIds: [] });

      await fireEvent.press(screen.getByTestId('boolean-option-b-true'));
      expect(onBool).toHaveBeenCalledWith({ type: 'boolean', selectedOptionId: 'b-true' });
    });

    it('supports Turkish characters in FillBlankQuestion', async () => {
      const onFill = jest.fn();
      await renderWithProviders(
        <FillBlankQuestion
          question={sevenTypeQuestions[3] as Extract<PublicQuestionDto, { type: 'fill' }>}
          value={undefined}
          onChange={onFill}
        />,
      );

      await fireEvent.changeText(screen.getByTestId('fill-blank-input'), 'İstanbul Üniversitesi');
      expect(onFill).toHaveBeenCalledWith({ type: 'fill', text: 'İstanbul Üniversitesi' });
    });

    it('initializes OrderingQuestion with seededShuffle and reorders via TalkBack Yukarı/Aşağı buttons', async () => {
      const orderingQ = sevenTypeQuestions[4] as Extract<PublicQuestionDto, { type: 'ordering' }>;
      const expectedShuffled = seededShuffle(orderingQ.items, orderingQ.id).map((i) => i.id);
      const onOrder = jest.fn();

      await renderWithProviders(
        <OrderingQuestion question={orderingQ} value={undefined} onChange={onOrder} />,
      );

      const secondItemId = expectedShuffled[1]!;
      await fireEvent.press(screen.getByTestId(`ordering-move-up-${secondItemId}`));

      const expectedAfterSwap = [...expectedShuffled];
      const tmp = expectedAfterSwap[0]!;
      expectedAfterSwap[0] = expectedAfterSwap[1]!;
      expectedAfterSwap[1] = tmp;

      expect(onOrder).toHaveBeenCalledWith({
        type: 'ordering',
        orderedOptionIds: expectedAfterSwap,
      });
    });

    it('pairs and clears items in MatchingQuestion', async () => {
      const matchingQ = sevenTypeQuestions[5] as Extract<PublicQuestionDto, { type: 'matching' }>;
      const onMatch = jest.fn();

      await renderWithProviders(
        <MatchingQuestion
          question={matchingQ}
          value={{ type: 'matching', pairs: { 'p-1': 'Arayüz Kütüphanesi' } }}
          onChange={onMatch}
        />,
      );

      await fireEvent.press(screen.getByTestId('matching-prompt-p-2'));
      await fireEvent.press(screen.getByTestId('matching-target-Yerel Veritabanı'));

      expect(onMatch).toHaveBeenCalledWith({
        type: 'matching',
        pairs: {
          'p-1': 'Arayüz Kütüphanesi',
          'p-2': 'Yerel Veritabanı',
        },
      });

      await fireEvent.press(screen.getByTestId('matching-clear-p-1'));
      expect(onMatch).toHaveBeenCalledWith({
        type: 'matching',
        pairs: {},
      });
    });

    it('keeps the clear control outside the prompt pressable (no nested buttons)', async () => {
      const matchingQ = sevenTypeQuestions[5] as Extract<PublicQuestionDto, { type: 'matching' }>;

      await renderWithProviders(
        <MatchingQuestion
          question={matchingQ}
          value={{ type: 'matching', pairs: { 'p-1': 'Arayüz Kütüphanesi' } }}
          onChange={jest.fn()}
        />,
      );

      // A pressable inside a pressable renders nested <button> elements on web
      // (hydration warning + unreliable clicks), so the clear control must be a sibling.
      const promptCard = screen.getByTestId('matching-prompt-p-1');
      expect(within(promptCard).queryByTestId('matching-clear-p-1')).toBeNull();
      expect(screen.getByTestId('matching-clear-p-1')).toBeTruthy();
    });

    it('supports ImageQuestion accessible region selection and point mode coordinates', async () => {
      const regionQ = sevenTypeQuestions[6] as Extract<PublicQuestionDto, { type: 'image' }>;
      const pointQ: Extract<PublicQuestionDto, { type: 'image' }> = {
        ...regionQ,
        id: 'q-image-point',
        selectionMode: 'point',
        regions: [],
      };
      const onRegion = jest.fn();
      const onPoint = jest.fn();

      await renderWithProviders(
        <>
          <ImageQuestion question={regionQ} value={undefined} onChange={onRegion} />
          <ImageQuestion question={pointQ} value={undefined} onChange={onPoint} />
        </>,
      );

      await fireEvent.press(screen.getByTestId('image-a11y-region-reg-db'));
      expect(onRegion).toHaveBeenCalledWith({
        type: 'image',
        selection: { kind: 'region', regionId: 'reg-db' },
      });

      await fireEvent.press(screen.getByTestId('image-point-center-btn'));
      expect(onPoint).toHaveBeenCalledWith({
        type: 'image',
        selection: { kind: 'point', xNorm: 0.5, yNorm: 0.5 },
      });
    });
  });

  describe('5. QuizScreen Akışı, Taslak Koruma, Double-Tap Kilidi ve Sonuç Ekranı', () => {
    it('opens a fresh attempt with a start card and enters the first question', async () => {
      const repo = createMockAssessmentRepo(sampleQuizDetail);
      await renderWithProviders(<QuizScreen quizId="quiz-1" assessmentRepo={repo} />);

      await waitFor(() => {
        expect(screen.getByTestId('quiz-start-btn')).toBeTruthy();
      });
      expect(screen.getByText('Sınava Başla')).toBeTruthy();
      expect(screen.queryByTestId('quiz-submit-btn')).toBeNull();

      await fireEvent.press(screen.getByTestId('quiz-start-btn'));
      await waitFor(() => {
        expect(screen.getByTestId('quiz-submit-btn')).toBeTruthy();
      });
      expect(screen.getByText('Soru 1 / ' + String(sampleQuizDetail.questions.length))).toBeTruthy();
    });

    it('restores saved draft after remount and locks double-tap submit', async () => {
      const twoQuestionQuiz: QuizDetailDto = {
        ...sampleQuizDetail,
        quiz: { ...sampleQuizDetail.quiz, questionCount: 2 },
        questions: [sevenTypeQuestions[0]!, sevenTypeQuestions[2]!],
      };

      const answers = {
        'q-single': { type: 'single' as const, selectedOptionId: 's-1' },
        'q-boolean': { type: 'boolean' as const, selectedOptionId: 'b-true' },
      };
      const requestHash = computeQuizRequestHash({
        quizId: twoQuestionQuiz.quiz.id,
        quizVersion: twoQuestionQuiz.quiz.version,
        answers,
      });

      let resolveSubmit: ((val: ReturnType<typeof ok<SubmitQuizOutcome>>) => void) | null = null;
      const submitSpy = jest.fn(
        () =>
          new Promise<ReturnType<typeof ok<SubmitQuizOutcome>>>((resolve) => {
            resolveSubmit = resolve;
          }),
      );

      const repo = createMockAssessmentRepo(twoQuestionQuiz, {
        loadDraft: jest.fn().mockResolvedValue(
          ok<QuizDraft>({
            accountId: 'user-1',
            quizId: 'quiz-1',
            quizVersion: 1,
            clientAttemptId: 'att-restored-1',
            state: 'READY',
            answers,
            updatedAt: '2026-11-26T10:00:00Z',
          }),
        ),
        submitQuiz: submitSpy,
      });

      await renderWithProviders(<QuizScreen quizId="quiz-1" assessmentRepo={repo} />);

      await waitFor(() => {
        expect(screen.getByTestId('quiz-submit-btn')).toBeTruthy();
        expect(screen.getByText('Gönderime hazır')).toBeTruthy();
      });

      const submitBtn = screen.getByTestId('quiz-submit-btn');
      await fireEvent.press(submitBtn);
      await fireEvent.press(submitBtn);

      await waitFor(() => {
        expect(submitSpy).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        resolveSubmit?.(
          ok({
            status: 'VERIFIED',
            receipt: {
              attemptId: 'srv-1',
              clientAttemptId: 'att-restored-1',
              accountId: 'user-1',
              quizId: 'quiz-1',
              quizVersion: 1,
              requestHash,
              score: 20,
              maxScore: 20,
              percent: 100,
              passPercent: 70,
              passed: true,
              xpAwarded: 50,
              lessonCompleted: true,
              verifiedAt: '2026-11-26T10:05:00Z',
              outcomes: [
                {
                  questionId: 'q-single',
                  correct: true,
                  pointsAwarded: 10,
                  maxPoints: 10,
                  explanation: 'Sunucu izinli açıklama.',
                },
                {
                  questionId: 'q-boolean',
                  correct: true,
                  pointsAwarded: 10,
                  maxPoints: 10,
                  explanation: null,
                },
              ],
            },
          }),
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId('quiz-result-verified')).toBeTruthy();
      });
      expect(screen.queryByTestId('quiz-verified-xp-badge')).toBeNull();
      expect(screen.getByText('Sunucu izinli açıklama.')).toBeTruthy();
    });

    it('shows zero fake confetti/XP on PENDING_REMOTE and polls readReceipt on check button', async () => {
      const onCheckStatus = jest.fn();

      await renderWithProviders(
        <QuizResultScreen
          quizId="quiz-1"
          state="PENDING_REMOTE"
          clientAttemptId="att-pending-1"
          receipt={null}
          onCheckStatus={onCheckStatus}
        />,
      );

      expect(screen.getByTestId('quiz-result-pending')).toBeTruthy();
      expect(screen.getAllByText('Senkronizasyon bekliyor').length).toBeGreaterThan(0);
      expect(screen.queryByTestId('quiz-verified-xp-badge')).toBeNull();
      expect(screen.queryByTestId('quiz-verified-celebration')).toBeNull();

      await fireEvent.press(screen.getByTestId('quiz-check-status-btn'));
      expect(onCheckStatus).toHaveBeenCalledTimes(1);
    });

    it('preserves clientAttemptId on ERROR retry', async () => {
      const onRetry = jest.fn();

      await renderWithProviders(
        <QuizResultScreen
          quizId="quiz-1"
          state="ERROR"
          clientAttemptId="att-err-99"
          receipt={null}
          errorMessage="Ağ zaman aşımı oluştu."
          onRetry={onRetry}
        />,
      );

      expect(screen.getByTestId('quiz-result-error')).toBeTruthy();
      expect(screen.getByText('Ağ zaman aşımı oluştu.')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('quiz-retry-btn'));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('keeps the start action and reports an error when starting a lesson fails', async () => {
      const learningRepo = createMockLearningRepo({
        markLessonStarted: jest.fn().mockResolvedValue(err(new AppError({
          code: 'NETWORK', messageKey: 'learning.startFailed', safeMessage: 'Ders başlatılamadı.',
        }))),
      });
      const detail = createSampleLessonDetail({ progress: null });
      await renderWithProviders(
        <LessonScreen courseId="course-1" lessonId="lesson-1" catalogRepo={createMockCatalogRepo(detail)}
          learningRepo={learningRepo} accountIdOverride="user-1" />,
      );
      await waitFor(() => expect(screen.getByText('Başla')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('lesson-start-resume-btn'));
      await waitFor(() => expect(screen.getByText('Ders başlatılamadı.')).toBeTruthy());
      expect(screen.getByText('Başla')).toBeTruthy();
    });

    it('does not carry a late lesson-start result into a different lesson', async () => {
      let resolveStart!: (result: ReturnType<typeof ok>) => void;
      const learningRepo = createMockLearningRepo({
        markLessonStarted: jest.fn().mockImplementation(() => new Promise((resolve) => { resolveStart = resolve; })),
      });
      const first = createSampleLessonDetail({ progress: null });
      const second = createSampleLessonDetail({
        lesson: { ...first.lesson, id: 'lesson-2' }, progress: null,
      });
      const catalogRepo = createMockCatalogRepo(first);
      function Harness() {
        const [showSecond, setShowSecond] = React.useState(false);
        return <>
          <NativeButton title="Diğer ders" onPress={() => setShowSecond(true)} />
          <LessonScreen courseId="course-1" lessonId={showSecond ? 'lesson-2' : 'lesson-1'}
            lessonDetailOverride={showSecond ? second : first} catalogRepo={catalogRepo}
            learningRepo={learningRepo} accountIdOverride="user-1" />
        </>;
      }
      await renderWithProviders(<Harness />);
      await fireEvent.press(screen.getByTestId('lesson-start-resume-btn'));
      await fireEvent.press(screen.getByText('Diğer ders'));
      await act(() => resolveStart(ok({ revision: 1 })));
      expect(screen.getByText('Başla')).toBeTruthy();
    });

    it('LessonScreen syncs markLessonStarted revision into LessonVideoPlayer checkpoint', async () => {
      const learningRepo = createMockLearningRepo({
        markLessonStarted: jest.fn().mockResolvedValue(
          ok({
            id: 'lp-1',
            profileId: 'user-1',
            lessonId: 'lesson-1',
            courseId: 'course-1',
            status: 'in_progress' as const,
            progressPercent: 10,
            positionSeconds: 0,
            revision: 3,
            startedAt: '2026-11-26T10:00:00Z',
            completedAt: null,
          }),
        ),
      });
      const detail = createSampleLessonDetail({
        progress: {
          id: 'lp-1',
          profileId: 'user-1',
          lessonId: 'lesson-1',
          courseId: 'course-1',
          status: 'not_started',
          progressPercent: 0,
          positionSeconds: 0,
          revision: 0,
          startedAt: null,
          completedAt: null,
        },
        blocks: [
          {
            id: 'blk-vid-sync',
            lessonId: 'lesson-1',
            position: 1,
            type: 'video',
            provider: 'supabase',
            videoId: 'vid-1',
            uri: 'https://cdn.beun.edu.tr/lessons/intro.mp4',
            caption: 'Senkron Video',
          },
        ],
      });
      const catalogRepo = createMockCatalogRepo(detail);

      await renderWithProviders(
        <LessonScreen
          courseId="course-1"
          lessonId="lesson-1"
          catalogRepo={catalogRepo}
          learningRepo={learningRepo}
          accountIdOverride="user-1"
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('lesson-start-resume-btn')).toBeTruthy();
      });

      await fireEvent.press(screen.getByTestId('lesson-start-resume-btn'));

      await waitFor(() => {
        expect(learningRepo.markLessonStarted).toHaveBeenCalled();
        expect(screen.getByText('Devam et')).toBeTruthy();
      });

      await fireEvent.press(screen.getByTestId('video-seek-forward-btn'));

      await waitFor(() => {
        expect(learningRepo.saveVideoPosition).toHaveBeenCalledWith(
          expect.objectContaining({
            lessonId: 'lesson-1',
            revision: 4,
          }),
        );
      });
    });
  });
});
