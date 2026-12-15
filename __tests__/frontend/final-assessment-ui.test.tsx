import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ok, err, AppError } from '@/contracts/errors';
import { FinalAssessmentScreen } from '@/features/assessment/ui/FinalAssessmentScreen';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({
    status: 'authenticated',
    isAuthenticated: true,
    session: { user: { id: 'student-a' } },
  }),
}));

const mockRepo = {
  getCourseFinal: jest.fn(),
  listMyFinalAttempts: jest.fn(),
  loadDraft: jest.fn(),
  saveDraft: jest.fn(),
  clearDraft: jest.fn(),
  submitFinalAttempt: jest.fn(),
  readFinalReceipt: jest.fn(),
};
jest.mock('@/providers/AppServicesProvider', () => ({
  useOptionalAppServices: () => ({}),
}));

const detail = {
  final: {
    id: 'final-1', courseId: 'course-1', title: 'Kurs Final Sınavı', description: 'Final açıklaması',
    version: 1, questionCount: 1, timeLimitSeconds: 600, passPercent: 70,
  },
  questions: [
    {
      id: 'q1', quizId: 'final-1', quizVersion: 1, type: 'single', prompt: 'Doğru seçenek hangisi?',
      points: 5, position: 1,
      options: [
        { id: 'o1', questionId: 'q1', label: 'Doğru cevap', position: 1 },
        { id: 'o2', questionId: 'q1', label: 'Yanlış cevap', position: 2 },
      ],
    },
  ],
};

async function show() {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={query}>
      <FinalAssessmentScreen courseId="course-1" finalPort={mockRepo as never} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockRepo.getCourseFinal.mockReset().mockResolvedValue(ok(detail));
  mockRepo.listMyFinalAttempts.mockReset().mockResolvedValue(ok([]));
  mockRepo.loadDraft.mockReset().mockResolvedValue(ok(null));
  mockRepo.saveDraft.mockReset().mockResolvedValue(ok(null));
  mockRepo.clearDraft.mockReset().mockResolvedValue(ok(undefined));
  mockRepo.submitFinalAttempt.mockReset();
  mockRepo.readFinalReceipt.mockReset();
});

test('renders the final start card with pass rule and empty history', async () => {
  await show();
  await waitFor(() => expect(screen.getByTestId('final-start-card')).toBeTruthy());
  expect(screen.getByText('Kurs Final Sınavı')).toBeTruthy();
  expect(screen.getByText(/Geçme: %70/)).toBeTruthy();
  expect(screen.getByText(/Henüz final denemesi yok/)).toBeTruthy();
});

test('starts a graded attempt and shows the first question', async () => {
  await show();
  await waitFor(() => expect(screen.getByTestId('final-start-btn')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('final-start-btn'));
  await waitFor(() => expect(screen.getByTestId('final-question-q1')).toBeTruthy());
  expect(screen.getByText('Doğru seçenek hangisi?')).toBeTruthy();
  expect(screen.getByTestId('final-prev-btn').props.accessibilityState.disabled).toBe(true);
});

test('lists previous attempts and opens a stored receipt', async () => {
  mockRepo.listMyFinalAttempts.mockResolvedValue(ok([
    { attemptId: 'attempt-1', finalId: 'final-1', courseId: 'course-1', title: 'Kurs Final Sınavı', percent: 80, passed: true, submittedAt: '2026-12-01T10:00:00.000Z' },
  ]));
  mockRepo.readFinalReceipt.mockResolvedValue(ok({
    attemptId: 'attempt-1'.padEnd(8, 'x'), clientAttemptId: 'attempt-1', finalId: 'final-1', finalVersion: 1,
    accountId: 'student-a', requestHash: 'a'.repeat(64), score: 8, maxScore: 10, percent: 80, passPercent: 70,
    passed: true, verifiedAt: '2026-12-01T10:00:00.000Z',
    outcomes: [{ questionId: 'q1', correct: true, pointsAwarded: 5, maxPoints: 5, explanation: 'Doğru.' }],
  }));
  await show();
  await waitFor(() => expect(screen.getByTestId('final-history-attempt-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('final-history-view-attempt-1'));
  await waitFor(() => expect(screen.getByTestId('final-result-card')).toBeTruthy());
  expect(screen.getByText('Geçtiniz')).toBeTruthy();
});

test('opens the submit confirmation after answering and pressing submit', async () => {
  await show();
  await waitFor(() => expect(screen.getByTestId('final-start-btn')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('final-start-btn'));
  await waitFor(() => expect(screen.getByTestId('final-question-q1')).toBeTruthy());
  await fireEvent.press(screen.getByText('Doğru cevap'));
  await waitFor(() => expect(screen.getByText('Yanıtlandı')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('final-submit-btn'));
  await waitFor(() => expect(screen.getByText('Finali gönder')).toBeTruthy());
});

test('reuses one client attempt id across final submit retries', async () => {
  const receipt = {
    attemptId: 'attempt-1', clientAttemptId: 'client', finalId: 'final-1', finalVersion: 1,
    accountId: 'student-a', requestHash: 'a'.repeat(64), score: 5, maxScore: 5, percent: 100,
    passPercent: 70, passed: true, verifiedAt: '2026-12-01T10:00:00.000Z',
    outcomes: [{ questionId: 'q1', correct: true, pointsAwarded: 5, maxPoints: 5, explanation: null }],
  };
  mockRepo.submitFinalAttempt
    .mockResolvedValueOnce(err(new AppError({
      code: 'NETWORK', messageKey: 'net', safeMessage: 'Bağlantı hatası.', retryable: true,
    })))
    .mockResolvedValueOnce(ok(receipt));

  await show();
  await waitFor(() => expect(screen.getByTestId('final-start-btn')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('final-start-btn'));
  await waitFor(() => expect(screen.getByTestId('final-question-q1')).toBeTruthy());
  await fireEvent.press(screen.getByText('Doğru cevap'));
  await waitFor(() => expect(screen.getByText('Yanıtlandı')).toBeTruthy());

  await fireEvent.press(screen.getByTestId('final-submit-btn'));
  await fireEvent.press(screen.getByText('Gönder'));
  await waitFor(() => expect(screen.getByText('Bağlantı hatası.')).toBeTruthy());
  const lockedOption = screen.getByTestId('single-option-o2');
  expect(lockedOption.props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(lockedOption);

  await fireEvent.press(screen.getByTestId('final-submit-btn'));
  await fireEvent.press(screen.getByText('Gönder'));
  await waitFor(() => expect(mockRepo.submitFinalAttempt).toHaveBeenCalledTimes(2));

  const firstId = mockRepo.submitFinalAttempt.mock.calls[0]![0].clientAttemptId;
  const secondId = mockRepo.submitFinalAttempt.mock.calls[1]![0].clientAttemptId;
  expect(typeof firstId).toBe('string');
  expect(secondId).toBe(firstId);
  expect(mockRepo.submitFinalAttempt.mock.calls[1]![0].requestHash)
    .toBe(mockRepo.submitFinalAttempt.mock.calls[0]![0].requestHash);
  expect(mockRepo.submitFinalAttempt.mock.calls[1]![0].answers)
    .toEqual(mockRepo.submitFinalAttempt.mock.calls[0]![0].answers);
});

test('A01-NEW-01 disables confirm button and blocks duplicate submit taps while pending', async () => {
  let resolveSubmit!: (value: ReturnType<typeof ok<any>>) => void;
  mockRepo.submitFinalAttempt.mockImplementationOnce(
    () => new Promise((resolve) => { resolveSubmit = resolve; }),
  );

  await show();
  await waitFor(() => expect(screen.getByTestId('final-start-btn')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('final-start-btn'));
  await waitFor(() => expect(screen.getByTestId('final-question-q1')).toBeTruthy());
  await fireEvent.press(screen.getByText('Doğru cevap'));
  await waitFor(() => expect(screen.getByText('Yanıtlandı')).toBeTruthy());

  await fireEvent.press(screen.getByTestId('final-submit-btn'));
  const confirmBtn = screen.getByTestId('final-submit-confirm-dialog-confirm');
  await fireEvent.press(confirmBtn);
  await waitFor(() => expect(mockRepo.submitFinalAttempt).toHaveBeenCalledTimes(1));

  await waitFor(() => {
    expect(screen.getByTestId('final-submit-confirm-dialog-confirm').props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });
  });

  await fireEvent.press(screen.getByTestId('final-submit-confirm-dialog-confirm'));
  expect(mockRepo.submitFinalAttempt).toHaveBeenCalledTimes(1);

  resolveSubmit(ok({
    attemptId: 'attempt-1', clientAttemptId: 'client', finalId: 'final-1', finalVersion: 1,
    accountId: 'student-a', requestHash: 'a'.repeat(64), score: 5, maxScore: 5, percent: 100,
    passPercent: 70, passed: true, verifiedAt: '2026-12-01T10:00:00.000Z',
    outcomes: [{ questionId: 'q1', correct: true, pointsAwarded: 5, maxPoints: 5, explanation: null }],
  }));
  await waitFor(() => expect(screen.getByTestId('final-result-card')).toBeTruthy());
});

test('A01-NEW-02 header back opens leave confirmation instead of submit dialog and never submits', async () => {
  await show();
  await waitFor(() => expect(screen.getByTestId('final-start-btn')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('final-start-btn'));
  await waitFor(() => expect(screen.getByTestId('final-question-q1')).toBeTruthy());
  await fireEvent.press(screen.getByText('Doğru cevap'));

  await fireEvent.press(screen.getByLabelText('Geri'));
  expect(screen.queryByTestId('final-submit-confirm-dialog')).toBeNull();
  expect(screen.getByTestId('final-leave-confirm-dialog')).toBeTruthy();

  await fireEvent.press(screen.getByTestId('final-leave-confirm-dialog-confirm'));
  await waitFor(() => expect(screen.getByTestId('final-start-card')).toBeTruthy());
  expect(mockRepo.submitFinalAttempt).not.toHaveBeenCalled();
});

test('shows DraftPersistenceBanner write_failed alert when saveDraft returns DRAFT_NOT_PERSISTED', async () => {
  (mockRepo as unknown as { saveDraft?: jest.Mock }).saveDraft = jest.fn().mockResolvedValue(
    err(new AppError({
      code: 'UNKNOWN',
      messageKey: 'assessment.draftNotPersisted',
      safeMessage: 'Sınav taslağı yerel depolamaya kaydedilemedi.',
      causeCode: 'DRAFT_NOT_PERSISTED',
    })),
  );

  await show();
  await waitFor(() => expect(screen.getByTestId('final-start-btn')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('final-start-btn'));
  await waitFor(() => expect(screen.getByTestId('final-question-q1')).toBeTruthy());
  await fireEvent.press(screen.getByText('Doğru cevap'));

  await waitFor(() => expect(screen.getByTestId('final-draft-persistence-banner')).toBeTruthy(), { timeout: 2500 });
  expect(screen.getByTestId('final-draft-persistence-banner').props.accessibilityRole).toBe('alert');
});
