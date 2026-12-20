import { summarizeReceiptOutcomes } from '@/features/assessment/domain/receiptPresentation';

describe('verified quiz receipt presentation', () => {
  it('does not invent counts or practice when review is absent or ambiguous', () => {
    expect(summarizeReceiptOutcomes([])).toEqual({ correct: null, incorrect: null, canPracticeWrong: false });
  });

  it('counts detailed correct and wrong outcomes without regrading', () => {
    expect(summarizeReceiptOutcomes([{ questionId: 'q1', correct: true }, { questionId: 'q2', correct: false }, { questionId: 'q3', correct: true }]))
      .toEqual({ correct: 2, incorrect: 1, canPracticeWrong: true });
  });

  it('preserves genuine zero wrong or zero correct when details exist', () => {
    expect(summarizeReceiptOutcomes([{ questionId: 'q1', correct: true }])).toEqual({ correct: 1, incorrect: 0, canPracticeWrong: false });
    expect(summarizeReceiptOutcomes([{ questionId: 'q1', correct: false }])).toEqual({ correct: 0, incorrect: 1, canPracticeWrong: true });
    expect(summarizeReceiptOutcomes([{ questionId: '', correct: false }])).toEqual({ correct: null, incorrect: null, canPracticeWrong: false });
  });
});
