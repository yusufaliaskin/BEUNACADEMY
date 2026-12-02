import type { PublicQuestionDto } from '@/contracts/models';
import { summarizePracticeProgress } from '@/features/assessment/ui/QuizPracticeScreen';

const single: PublicQuestionDto = {
  id: 'q-1',
  quizId: 'quiz-1',
  quizVersion: 1,
  type: 'single',
  prompt: 'Bir soru',
  points: 10,
  position: 1,
  options: [
    { id: 'opt-1', questionId: 'q-1', label: 'A', position: 1 },
    { id: 'opt-2', questionId: 'q-1', label: 'B', position: 2 },
  ],
};

const boolean: PublicQuestionDto = {
  id: 'q-2',
  quizId: 'quiz-1',
  quizVersion: 1,
  type: 'boolean',
  prompt: 'Doğru mu?',
  points: 10,
  position: 2,
  options: [
    { id: 'opt-true', questionId: 'q-2', label: 'Doğru', position: 1 },
    { id: 'opt-false', questionId: 'q-2', label: 'Yanlış', position: 2 },
  ],
};

describe('summarizePracticeProgress', () => {
  it('counts only valid answers toward the submit gate', () => {
    expect(summarizePracticeProgress([single, boolean], {})).toEqual({ answered: 0, total: 2, allAnswered: false });
    expect(summarizePracticeProgress([single, boolean], { 'q-1': { type: 'single', selectedOptionId: 'opt-1' } }))
      .toEqual({ answered: 1, total: 2, allAnswered: false });
    expect(summarizePracticeProgress([single, boolean], { 'q-1': { type: 'single', selectedOptionId: 'missing' } }))
      .toEqual({ answered: 0, total: 2, allAnswered: false });
  });

  it('opens the gate only when every practice question is answered', () => {
    const answers = {
      'q-1': { type: 'single', selectedOptionId: 'opt-1' } as const,
      'q-2': { type: 'boolean', selectedOptionId: 'opt-true' } as const,
    };
    expect(summarizePracticeProgress([single, boolean], answers)).toEqual({ answered: 2, total: 2, allAnswered: true });
  });

  it('never opens the gate for an empty question list', () => {
    expect(summarizePracticeProgress([], {})).toEqual({ answered: 0, total: 0, allAnswered: false });
  });
});
