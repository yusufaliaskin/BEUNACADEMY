import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ok, err, AppError, type Result } from '@/contracts/errors';
import type { LocalLearningHttpPort, LocalLessonDto, LocalLessonProgressWriteDto } from '@/features/learning/data/localLearningHttpRepository';
import { LocalWrittenLessonScreen, parseLocalLessonQuizMeta } from '@/features/learning/ui/LocalWrittenLessonScreen';
import { ThemeProvider } from '@/providers/ThemeProvider';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace }) }));
jest.mock('react-native-reanimated', () => {
  const View = jest.requireActual('react-native').View;
  const shared = (value: unknown) => ({ value, get: () => value, set: (next: unknown) => { value = next; }, addListener: jest.fn(), removeListener: jest.fn(), modify: jest.fn() });
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (c: unknown) => c },
    useSharedValue: (value: unknown) => shared(value),
    useAnimatedStyle: () => ({}),
    interpolate: (value: number) => value,
    runOnJS: (fn: (...args: never[]) => unknown) => fn,
    Easing: { out: (fn: unknown) => fn, in: (fn: unknown) => fn, quad: (v: number) => v, cubic: (v: number) => v },
    FadeIn: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
    FadeInDown: { duration: () => ({}) },
    FadeInRight: { duration: () => ({}) },
    LinearTransition: { duration: () => ({}) },
    useReducedMotion: () => false,
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
    cancelAnimation: jest.fn(),
  };
});

function renderScreen(port: LocalLearningHttpPort) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}><SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 44, left: 0, right: 0, bottom: 34 } }}><ThemeProvider><LocalWrittenLessonScreen localLearning={port} accountId="student-1" courseId="course-beun-python-101" lessonId="lesson-1" /></ThemeProvider></SafeAreaProvider></QueryClientProvider>);
}

const lesson: LocalLessonDto = { course: { id: 'course-beun-python-101', slug: 'python', title: 'Python' }, module: { id: 'module-1', title: 'Başlangıç', position: 1 }, lesson: { id: 'lesson-1', title: 'Değişkenler', type: 'reading', position: 1, estimatedMinutes: 5, objective: 'Değişkenleri öğren.' }, quiz: null, previousLesson: null, nextLesson: null, blocks: [{ id: 'block-1', type: 'paragraph', position: 1, fields: { text: 'İçerik' } }] };
const quizLesson: LocalLessonDto = { ...lesson, quiz: { id: 'quiz-beun-python-m1', title: 'Modül 1 Değerlendirme', passPercent: 70 } };
const lessonWithNavigation: LocalLessonDto = {
  ...lesson,
  previousLesson: { id: 'lesson-0', title: 'Giriş' },
  nextLesson: { id: 'lesson-2', title: 'Döngüler' },
};
const progress = { courseId: 'course-beun-python-101', items: [] };
function makePort(
  saveResult: Result<LocalLessonProgressWriteDto> = ok({ courseId: 'course-beun-python-101', lessonId: 'lesson-1', revision: 1 }),
  lessonResult: LocalLessonDto = lesson,
): LocalLearningHttpPort {
  return {
    listEnrollments: jest.fn(async () => ok({ items: [] })),
    enroll: jest.fn(),
    getLesson: jest.fn(async () => ok(lessonResult)),
    getCourseProgress: jest.fn(async () => ok(progress)),
    saveLessonProgress: jest.fn(async () => saveResult),
  };
}

describe('local protected written lesson', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockReplace.mockClear();
  });

  it('renders protected content and persists completion', async () => {
    const service = makePort();
    const view = await renderScreen(service);
    expect(await view.findByText('Değişkenler')).toBeTruthy();
    expect(view.getByText('İçerik')).toBeTruthy();
    await fireEvent.press(view.getByTestId('local-lesson-complete'));
    await waitFor(() => expect(service.saveLessonProgress).toHaveBeenCalledWith(expect.objectContaining({ courseId: 'course-beun-python-101', lessonId: 'lesson-1', completedPercent: 100, completed: true })));
    // Wait for the post-save progress invalidation so no async query notification leaks past the test.
    await waitFor(() => expect(service.getCourseProgress).toHaveBeenCalledTimes(2));
  });

  it('keeps completion retryable when persistence fails', async () => {
    const service = makePort(err(new AppError({ code: 'NETWORK', messageKey: 'test', safeMessage: 'Kaydedilemedi.' })));
    const view = await renderScreen(service);
    await fireEvent.press(await view.findByTestId('local-lesson-complete'));
    expect(await view.findByText('Kaydedilemedi.')).toBeTruthy();
    expect(view.getByTestId('local-lesson-complete')).toBeTruthy();
  });

  it('shows the quiz CTA instead of completion when the lesson payload carries quiz meta', async () => {
    const service = makePort(undefined, quizLesson);
    const view = await renderScreen(service);
    expect(await view.findByTestId('local-lesson-quiz-cta')).toBeTruthy();
    expect(view.getByText('Modül 1 Değerlendirme')).toBeTruthy();
    expect(view.getByText('Geçme notu: %70. Bu ders sınavı geçince tamamlanır.')).toBeTruthy();
    expect(view.queryByTestId('local-lesson-complete')).toBeNull();

    await fireEvent.press(view.getByTestId('local-lesson-quiz-cta'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/quiz/[id]',
      params: { id: 'quiz-beun-python-m1', courseId: 'course-beun-python-101', lessonId: 'lesson-1' },
    });
    expect(service.saveLessonProgress).not.toHaveBeenCalled();
  });

  it('keeps the completion button when quiz meta is null', async () => {
    const service = makePort();
    const view = await renderScreen(service);
    expect(await view.findByTestId('local-lesson-complete')).toBeTruthy();
    expect(view.queryByTestId('local-lesson-quiz-cta')).toBeNull();
  });

  it('navigates to previous and next lessons from the lesson footer', async () => {
    const service = makePort(undefined, lessonWithNavigation);
    const view = await renderScreen(service);
    expect(await view.findByTestId('local-lesson-prev')).toBeTruthy();

    await fireEvent.press(view.getByTestId('local-lesson-next'));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/lesson/[id]',
      params: { id: 'lesson-2', courseId: 'course-beun-python-101' },
    });

    await fireEvent.press(view.getByTestId('local-lesson-prev'));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/lesson/[id]',
      params: { id: 'lesson-0', courseId: 'course-beun-python-101' },
    });
  });

  it('completes and continues to the next lesson only after the write succeeds', async () => {
    const service = makePort(undefined, lessonWithNavigation);
    const view = await renderScreen(service);
    await fireEvent.press(await view.findByTestId('local-lesson-complete-continue'));

    await waitFor(() => expect(service.saveLessonProgress).toHaveBeenCalledWith(expect.objectContaining({
      courseId: 'course-beun-python-101',
      lessonId: 'lesson-1',
      completed: true,
      completedPercent: 100,
    })));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/lesson/[id]',
      params: { id: 'lesson-2', courseId: 'course-beun-python-101' },
    }));
  });

  it('does not advance when the completion write fails', async () => {
    const service = makePort(
      err(new AppError({ code: 'NETWORK', messageKey: 'test', safeMessage: 'Kaydedilemedi.' })),
      lessonWithNavigation,
    );
    const view = await renderScreen(service);
    await fireEvent.press(await view.findByTestId('local-lesson-complete-continue'));
    expect(await view.findByText('Kaydedilemedi.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('feature-detects malformed or absent quiz meta without crashing', () => {
    expect(parseLocalLessonQuizMeta(undefined)).toBeNull();
    expect(parseLocalLessonQuizMeta(null)).toBeNull();
    expect(parseLocalLessonQuizMeta('quiz-1')).toBeNull();
    expect(parseLocalLessonQuizMeta({ id: '' })).toBeNull();
    expect(parseLocalLessonQuizMeta({ id: 'quiz-1', title: 42 })).toBeNull();
    expect(parseLocalLessonQuizMeta({ id: 'quiz-1', passPercent: '70' })).toBeNull();
    expect(parseLocalLessonQuizMeta({ id: 'quiz-1' })).toEqual({ id: 'quiz-1', title: 'Değerlendirme Sınavı', passPercent: null });
  });
});