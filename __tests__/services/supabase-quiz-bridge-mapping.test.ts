import {
  buildSharedReceipt,
  mapSharedQuizDetail,
  toSharedQuizResponses,
} from '@/features/assessment/data/supabaseAssessmentRepository';
import type { ClientAttemptId, QuizId, Sha256Hex, UserId } from '@/contracts/models';

const info = {
  accountId: 'user-1' as UserId,
  clientAttemptId: 'client-1' as ClientAttemptId,
  quizId: 'quiz-m1' as QuizId,
  quizVersion: 3,
  requestHash: 'a'.repeat(64) as Sha256Hex,
};

describe('shared quiz bridge mapping', () => {
  it('maps api_quiz_detail without leaking answer keys', () => {
    const detail = mapSharedQuizDetail({
      id: 'quiz-m1',
      lessonId: 'lesson-1',
      courseId: 'course-1',
      title: 'Modül 1',
      description: 'Açıklama',
      quizVersion: 3,
      questionCount: 1,
      timeLimitSeconds: 600,
      passPercent: 70,
      xpReward: 0,
      position: 1,
      questions: [
        {
          id: 'q1',
          quizId: 'quiz-m1',
          type: 'single',
          prompt: 'Soru',
          payload: {},
          points: 10,
          position: 1,
          options: [
            { id: 'o1', label: 'A', position: 1 },
            { id: 'o2', label: 'B', position: 2 },
          ],
        },
      ],
    });

    expect(detail?.quiz).toMatchObject({ id: 'quiz-m1', version: 3, passPercent: 70 });
    expect(detail?.questions).toHaveLength(1);
    const first = detail?.questions[0];
    expect(first && 'options' in first ? first.options.length : 0).toBe(2);
    expect(JSON.stringify(detail)).not.toContain('isCorrect');
    expect(JSON.stringify(detail)).not.toContain('is_correct');
  });

  it('builds a verified receipt from the shared submit result', () => {
    const receipt = buildSharedReceipt({
      attemptId: 'attempt-9',
      quizId: 'quiz-m1',
      lessonId: 'lesson-1',
      score: 10,
      maxScore: 20,
      percent: 50,
      passPercent: 70,
      passed: false,
      completedAt: '2026-12-02T10:00:00Z',
      review: [
        { questionId: 'q1', points: 10, pointsAwarded: 10, isCorrect: true, explanation: 'Doğru.' },
        { questionId: 'q2', points: 10, pointsAwarded: 0, isCorrect: false, explanation: 'Yanlış.' },
      ],
    }, info);

    expect(receipt).toMatchObject({
      attemptId: 'attempt-9',
      clientAttemptId: 'client-1',
      accountId: 'user-1',
      quizId: 'quiz-m1',
      quizVersion: 3,
      score: 10,
      maxScore: 20,
      percent: 50,
      passed: false,
      lessonCompleted: false,
      verifiedAt: '2026-12-02T10:00:00Z',
    });
    expect(receipt?.outcomes).toHaveLength(2);
    expect(receipt?.outcomes[1]).toMatchObject({ questionId: 'q2', correct: false, pointsAwarded: 0, maxPoints: 10 });
  });

  it('marks lesson completion only for a passed attempt tied to a lesson', () => {
    const receipt = buildSharedReceipt({
      attemptId: 'attempt-10',
      lessonId: 'lesson-1',
      score: 20,
      maxScore: 20,
      percent: 100,
      passPercent: 70,
      passed: true,
      completedAt: '2026-12-02T10:05:00Z',
      review: [],
    }, info);
    expect(receipt?.lessonCompleted).toBe(true);
    expect(buildSharedReceipt({}, info)).toBeNull();
  });

  it('does not invent wrong answers from malformed review while preserving the score', () => {
    const receipt = buildSharedReceipt({ attemptId: 'attempt-11', percent: 80, score: 8, maxScore: 10,
      review: [{ questionId: 'q1', isCorrect: true }, { questionId: 'q2' }] }, info);
    expect(receipt).toMatchObject({ percent: 80, score: 8, maxScore: 10, outcomes: [] });
  });
});


describe('canonical → shared answer adapter', () => {
  it('maps each question type to the api_score_question response shape', () => {
    const mapped = toSharedQuizResponses({
      q1: { type: 'single', selectedOptionId: 'o1' },
      q2: { type: 'boolean', selectedOptionId: 'o2' },
      q3: { type: 'multiple', selectedOptionIds: ['o1', 'o2'] },
      q4: { type: 'fill', text: 'elif' },
      q5: { type: 'ordering', orderedOptionIds: ['a', 'b', 'c'] },
      q6: { type: 'matching', pairs: { p1: 'Hedef A' } },
      q7: { type: 'image', selection: { kind: 'region', regionId: 'r1' } },
    });

    expect(mapped.q1).toEqual({ optionId: 'o1' });
    expect(mapped.q2).toEqual({ optionId: 'o2' });
    expect(mapped.q3).toEqual({ optionIds: ['o1', 'o2'] });
    expect(mapped.q4).toEqual({ text: 'elif' });
    expect(mapped.q5).toEqual({ order: ['a', 'b', 'c'] });
    expect(mapped.q6).toEqual({ matches: { p1: 'Hedef A' } });
    expect(mapped.q7).toEqual({ regionId: 'r1' });
  });
});
