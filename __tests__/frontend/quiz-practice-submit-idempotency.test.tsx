import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { err, ok, AppError } from '@/contracts/errors';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { QuizPracticeScreen } from '@/features/assessment/ui/QuizPracticeScreen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

jest.mock('@/providers/AppServicesProvider', () => ({
  useOptionalAppServices: () => ({ assessment: {}, assessmentExtras: {} }),
}));

jest.mock('@/features/learning/hooks/useAccountQueryScope', () => ({
  usePersonalAccountScope: () => ({ accountId: 'student-a', canAccessPersonalData: true }),
}));

const mockSubmitPracticeAttempt = jest.fn();
const mockReadReceipt = jest.fn();
const mockGetQuiz = jest.fn();

jest.mock('@/features/assessment/data/supabasePracticePort', () => ({
  createSupabasePracticeRepository: () => ({
    readReceipt: (...args: unknown[]) => mockReadReceipt(...args),
    getQuiz: (...args: unknown[]) => mockGetQuiz(...args),
    submitPracticeAttempt: (...args: unknown[]) => mockSubmitPracticeAttempt(...args),
  }),
}));

const question = {
  id: 'q-1',
  quizId: 'quiz-1',
  quizVersion: 1,
  type: 'single' as const,
  prompt: 'Doğru seçenek hangisi?',
  points: 10,
  position: 1,
  options: [
    { id: 'opt-1', questionId: 'q-1', label: 'A', position: 1 },
    { id: 'opt-2', questionId: 'q-1', label: 'B', position: 2 },
  ],
};

const quiz = { quiz: { id: 'quiz-1', version: 1 }, questions: [question] };

const receipt = {
  attemptId: 'attempt-1',
  outcomes: [{ questionId: 'q-1', correct: false, pointsAwarded: 0, maxPoints: 10, explanation: null }],
};

function renderScreen() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <QuizPracticeScreen quizId="quiz-1" attemptId="attempt-1" />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockReadReceipt.mockReset().mockResolvedValue(ok(receipt));
  mockGetQuiz.mockReset().mockResolvedValue(ok(quiz));
  mockSubmitPracticeAttempt.mockReset();
});

test('reuses one client attempt id across submit retries', async () => {
  mockSubmitPracticeAttempt
    .mockResolvedValueOnce(err(new AppError({ code: 'NETWORK', messageKey: 'net', safeMessage: 'Bağlantı hatası.', retryable: true })))
    .mockResolvedValueOnce(ok({ percent: 100, score: 10, maxScore: 10, outcomes: [{ questionId: 'q-1', correct: true, pointsAwarded: 10, maxPoints: 10, explanation: null }] }));

  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('single-option-opt-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('single-option-opt-1'));

  const submitButton = screen.getByTestId('quiz-practice-submit');
  await waitFor(() => expect(submitButton.props.accessibilityState.disabled).toBe(false));
  await fireEvent.press(submitButton);

  await waitFor(() => expect(mockSubmitPracticeAttempt).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByText('Bağlantı hatası.')).toBeTruthy());

  const lockedOption = screen.getByTestId('single-option-opt-2');
  expect(lockedOption.props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(lockedOption);

  const retryButton = screen.getByTestId('quiz-practice-submit');
  await waitFor(() => expect(retryButton.props.accessibilityState.disabled).toBe(false));
  await fireEvent.press(retryButton);

  await waitFor(() => expect(mockSubmitPracticeAttempt).toHaveBeenCalledTimes(2));

  const firstId = mockSubmitPracticeAttempt.mock.calls[0]![0].clientAttemptId;
  const secondId = mockSubmitPracticeAttempt.mock.calls[1]![0].clientAttemptId;
  expect(typeof firstId).toBe('string');
  expect(secondId).toBe(firstId);
  expect(mockSubmitPracticeAttempt.mock.calls[1]![0].requestHash)
    .toBe(mockSubmitPracticeAttempt.mock.calls[0]![0].requestHash);
  expect(mockSubmitPracticeAttempt.mock.calls[1]![0].answers)
    .toEqual(mockSubmitPracticeAttempt.mock.calls[0]![0].answers);
});
