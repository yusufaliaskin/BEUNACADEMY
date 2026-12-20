export function summarizeReceiptOutcomes(outcomes: readonly { questionId: string; correct: boolean }[]): {
  correct: number | null; incorrect: number | null; canPracticeWrong: boolean;
} {
  if (!outcomes.length || outcomes.some((item) => !item.questionId || typeof item.correct !== 'boolean') ||
      new Set(outcomes.map((item) => item.questionId)).size !== outcomes.length) {
    return { correct: null, incorrect: null, canPracticeWrong: false };
  }
  const correct = outcomes.filter((item) => item.correct).length;
  const incorrect = outcomes.length - correct;
  return { correct, incorrect, canPracticeWrong: incorrect > 0 };
}
