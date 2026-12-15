import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok } from '@/contracts/errors';
import type { QuizDetailDto } from '@/contracts/models';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { QuizScreen } from '@/features/assessment/ui/QuizScreen';
import { StudioCoverField } from '@/features/studio/ui/StudioCoverField';

const mockUploadCourseCover = jest.fn();
const mockCleanupAbandonedCourseCover = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  launchImageLibraryAsync: jest.fn().mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///cover.jpg', mimeType: 'image/jpeg', fileSize: 1024 }],
  }),
}));

jest.mock('@/features/studio/data/courseCoverService', () => ({
  uploadCourseCover: (...args: unknown[]) => mockUploadCourseCover(...args),
  cleanupAbandonedCourseCover: (...args: unknown[]) => mockCleanupAbandonedCourseCover(...args),
}));

jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({
    status: 'authenticated',
    session: { user: { id: 'student-1', email: 'student@beun.edu.tr', providers: ['email'] } },
    signOutLocal: jest.fn(),
  }),
}));

jest.mock('@/features/learning/hooks/useAccountQueryScope', () => ({
  ...jest.requireActual<typeof import('@/features/learning/hooks/useAccountQueryScope')>('@/features/learning/hooks/useAccountQueryScope'),
  usePersonalAccountScope: () => ({
    accountId: 'student-1',
    canAccessPersonalData: true,
  }),
}));

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, right: 0, bottom: 0, left: 0 },
        }}
      >
        <ThemeProvider initialPreference="light" initialReduceMotion>
          {ui}
        </ThemeProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

const sampleQuiz: QuizDetailDto = {
  quiz: {
    id: 'quiz-1',
    courseId: 'course-1',
    lessonId: 'lesson-1',
    title: 'Python Quiz',
    description: null,
    passPercent: 70,
    timeLimitSeconds: null,
    xpReward: 20,
    position: 1,
    version: 1,
    questionCount: 1,
  },
  questions: [
    {
      id: 'q1',
      quizId: 'quiz-1',
      quizVersion: 1,
      type: 'single',
      prompt: 'Hangisi doğru?',
      points: 10,
      position: 1,
      options: [
        { id: 'o1', questionId: 'q1', label: 'Seçenek A', position: 1 },
        { id: 'o2', questionId: 'q1', label: 'Seçenek B', position: 2 },
      ],
    },
  ],
};

describe('OFF3-UI-WIRING-1', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('QuizScreen renders DraftPersistenceBanner write_failed alert and retries saveDraft', async () => {
    const saveDraft = jest
      .fn()
      .mockResolvedValueOnce(
        err(new AppError({
          code: 'UNKNOWN',
          messageKey: 'assessment.draftNotPersisted',
          safeMessage: 'Sınav taslağı yerel depolamaya kaydedilemedi.',
          causeCode: 'DRAFT_NOT_PERSISTED',
        })),
      )
      .mockResolvedValueOnce(ok(undefined));

    const fakeRepo = {
      getQuiz: jest.fn().mockResolvedValue(ok(sampleQuiz)),
      loadDraft: jest.fn().mockResolvedValue(ok(null)),
      saveDraft,
      clearDraft: jest.fn().mockResolvedValue(ok(undefined)),
      submitQuiz: jest.fn(),
      readReceipt: jest.fn(),
    } as never;

    await wrap(<QuizScreen quizId="quiz-1" assessmentRepo={fakeRepo} accountIdOverride="student-1" />);

    await fireEvent.press(await waitFor(() => screen.getByTestId('quiz-start-btn')));
    await fireEvent.press(await waitFor(() => screen.getByText('Seçenek A')));

    await waitFor(() => expect(screen.getByTestId('quiz-draft-persistence-banner')).toBeTruthy());
    expect(screen.getByTestId('quiz-draft-persistence-banner').props.accessibilityRole).toBe('alert');

    await fireEvent.press(screen.getByText('Tekrar Kaydet'));
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2));
  });

  it('QuizScreen renders DraftPersistenceBanner quarantined alert when loadDraft returns DRAFT_QUARANTINED', async () => {
    const fakeRepo = {
      getQuiz: jest.fn().mockResolvedValue(ok(sampleQuiz)),
      loadDraft: jest.fn().mockResolvedValue(
        err(new AppError({
          code: 'UNKNOWN',
          messageKey: 'assessment.draftQuarantined',
          safeMessage: 'Bozuk veya uyumsuz sınav taslağı güvenli biçimde karantinaya alındı.',
          causeCode: 'DRAFT_QUARANTINED',
        })),
      ),
      saveDraft: jest.fn().mockResolvedValue(ok(undefined)),
      clearDraft: jest.fn().mockResolvedValue(ok(undefined)),
      submitQuiz: jest.fn(),
      readReceipt: jest.fn(),
    } as never;

    await wrap(<QuizScreen quizId="quiz-1" assessmentRepo={fakeRepo} accountIdOverride="student-1" />);

    await fireEvent.press(await waitFor(() => screen.getByTestId('quiz-start-btn')));
    await waitFor(() => expect(screen.getByTestId('quiz-draft-persistence-banner')).toBeTruthy());
    expect(screen.getByTestId('quiz-draft-persistence-banner').props.accessibilityRole).toBe('alert');
    expect(screen.getByText(/karantinaya alındı/i)).toBeTruthy();
  });

  it('StudioCoverField cleans up unsaved pending cover on unmount (discard)', async () => {
    mockUploadCourseCover.mockResolvedValueOnce({
      coverKey: 'courses/c-1/covers/abandoned.jpg',
      publicUrl: 'https://cdn/abandoned.jpg',
    });
    mockCleanupAbandonedCourseCover.mockResolvedValueOnce(ok(undefined));

    const onUploaded = jest.fn();
    const view = await wrap(
      <StudioCoverField courseId="c-1" coverKey={null} savedCoverKey={null} onUploaded={onUploaded} />,
    );
    await fireEvent.press(screen.getByTestId('studio-course-cover-pick'));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));

    await act(async () => {
      await view.unmount();
    });
    expect(mockCleanupAbandonedCourseCover).toHaveBeenCalledWith('courses/c-1/covers/abandoned.jpg');
  });

  it('StudioCoverField does NOT clean up cover on unmount once savedCoverKey matches', async () => {
    const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native');
    mockUploadCourseCover.mockResolvedValueOnce({
      coverKey: 'courses/c-1/covers/saved.jpg',
      publicUrl: 'https://cdn/saved.jpg',
    });

    const onUploaded = jest.fn();
    function Harness() {
      const [key, setKey] = React.useState<string | null>(null);
      const [saved, setSaved] = React.useState<string | null>(null);
      return (
        <>
          <StudioCoverField
            courseId="c-1"
            coverKey={key}
            savedCoverKey={saved}
            onUploaded={(nextKey) => {
              setKey(nextKey);
              onUploaded(nextKey);
            }}
          />
          <Pressable testID="mock-parent-save" onPress={() => setSaved(key)}>
            <Text>Save</Text>
          </Pressable>
        </>
      );
    }

    const view = await wrap(<Harness />);
    await fireEvent.press(screen.getByTestId('studio-course-cover-pick'));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));

    await fireEvent.press(screen.getByTestId('mock-parent-save'));

    await act(async () => {
      await view.unmount();
    });
    expect(mockCleanupAbandonedCourseCover).not.toHaveBeenCalled();
  });
});
