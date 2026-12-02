import { ok } from '@/contracts/errors';
import { createSupabasePracticeRepository } from '@/features/assessment/data/supabasePracticePort';

const receipt = {
  attemptId: 'server-attempt-1',
  clientAttemptId: 'client-graded-1',
  accountId: 'user-1',
  quizId: 'quiz-1',
  quizVersion: 1,
  requestHash: 'h',
  score: 0,
  maxScore: 20,
  percent: 0,
  passPercent: 70,
  passed: false,
  xpAwarded: 0,
  lessonCompleted: false,
  verifiedAt: '2026-12-02T10:00:00Z',
  outcomes: [
    { questionId: 'q1', correct: false, pointsAwarded: 0, maxPoints: 10, explanation: null },
    { questionId: 'q2', correct: false, pointsAwarded: 0, maxPoints: 10, explanation: null },
  ],
} as never;

describe('supabase practice port', () => {
  it('starts practice from the graded receipt and submits only practice questions', async () => {
    const startPractice = jest.fn(async () => ok({
      attemptId: 'practice-1',
      quizId: 'quiz-1' as never,
      questions: [
        { id: 'q1' as never },
        { id: 'q2' as never },
      ],
    }));
    const submitPractice = jest.fn(async () => ok({
      attemptId: 'practice-1',
      status: 'completed' as const,
      score: 20,
      maxScore: 20,
      percent: 100,
      outcomes: [],
    }));
    const repo = createSupabasePracticeRepository({
      assessment: {
        readReceipt: async () => ok(receipt),
        getQuiz: async () => ok({ quiz: {}, questions: [] } as never),
      },
      extras: { startPractice, submitPractice } as never,
      sourceClientAttemptId: 'client-graded-1',
    });

    const result = await repo.submitPracticeAttempt({
      quizId: 'quiz-1',
      clientAttemptId: 'practice-client-1',
      quizVersion: 1,
      requestHash: 'h',
      answers: {
        q1: { type: 'single', selectedOptionId: 'o1' } as never,
        qOther: { type: 'single', selectedOptionId: 'o9' } as never,
      },
      questionIds: ['q1', 'q2'],
    });

    expect(startPractice).toHaveBeenCalledWith({
      quizId: 'quiz-1',
      sourceAttemptId: 'server-attempt-1',
      clientAttemptId: 'practice-client-1',
    });
    expect(submitPractice).toHaveBeenCalledWith({
      attemptId: 'practice-1',
      answers: { q1: { type: 'single', selectedOptionId: 'o1' } },
    });
    expect(result.ok && result.data.percent).toBe(100);
  });

  it('fails honestly when the graded receipt is missing', async () => {
    const repo = createSupabasePracticeRepository({
      assessment: { readReceipt: async () => ok(null), getQuiz: jest.fn() as never },
      extras: { startPractice: jest.fn(), submitPractice: jest.fn() } as never,
      sourceClientAttemptId: 'missing',
    });
    const res = await repo.submitPracticeAttempt({
      quizId: 'quiz-1', clientAttemptId: 'p1', quizVersion: 1, requestHash: 'h', answers: {}, questionIds: [],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NOT_FOUND');
  });
});
