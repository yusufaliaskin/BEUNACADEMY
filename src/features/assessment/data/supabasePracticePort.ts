import { AppError, err, type Result } from '@/contracts/errors';
import type {
  QuizAnswerPayload,
  QuizDetailDto,
  QuizId,
  QuestionGradingOutcome,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import type { AssessmentRepository } from '@/contracts/repositories';
import type { SupabaseAssessmentExtrasRepository } from '@/features/assessment/data/supabaseAssessmentExtrasRepository';

export interface PracticeSubmitInput {
  readonly quizId: string;
  readonly clientAttemptId: string;
  readonly quizVersion: number;
  readonly requestHash: string;
  readonly answers: Readonly<Record<string, QuizAnswerPayload>>;
  readonly questionIds: readonly string[];
}

export interface PracticeSubmitResult {
  readonly percent: number;
  readonly score: number;
  readonly maxScore: number;
  readonly outcomes: readonly QuestionGradingOutcome[];
}

/** Minimal surface the practice screen consumes; implemented by the local HTTP repo too. */
export interface PracticeScreenRepository {
  readReceipt(clientAttemptId: string): Promise<Result<VerifiedQuizReceipt | null>>;
  getQuiz(quizId: QuizId): Promise<Result<QuizDetailDto>>;
  submitPracticeAttempt(input: PracticeSubmitInput): Promise<Result<PracticeSubmitResult>>;
}

/**
 * Supabase-backed practice port: reads the graded receipt, starts a practice attempt
 * from the wrong-answer set, then submits only the practice questions.
 * Practice never touches graded receipts, lesson progress, XP or completion.
 */
export function createSupabasePracticeRepository(options: {
  readonly assessment: Pick<AssessmentRepository, 'readReceipt' | 'getQuiz'>;
  readonly extras: SupabaseAssessmentExtrasRepository;
  readonly sourceClientAttemptId: string;
}): PracticeScreenRepository {
  return {
    readReceipt: (clientAttemptId) => options.assessment.readReceipt(clientAttemptId),
    getQuiz: (quizId) => options.assessment.getQuiz(quizId),
    async submitPracticeAttempt(input) {
      const receiptRes = await options.assessment.readReceipt(options.sourceClientAttemptId);
      if (!receiptRes.ok) return receiptRes;
      if (!receiptRes.data) {
        return err(new AppError({
          code: 'NOT_FOUND',
          messageKey: 'quiz.practiceReceiptMissing',
          safeMessage: 'Tekrar çalışma için doğrulanmış sınav sonucu bulunamadı.',
          retryable: false,
          causeCode: 'PRACTICE_RECEIPT_MISSING',
        }));
      }
      const startRes = await options.extras.startPractice({
        quizId: input.quizId as never,
        sourceAttemptId: receiptRes.data.attemptId,
        clientAttemptId: input.clientAttemptId,
      });
      if (!startRes.ok) return startRes;
      const allowed = new Set(startRes.data.questions.map((question) => question.id));
      const subset: Record<string, QuizAnswerPayload> = {};
      for (const [questionId, answer] of Object.entries(input.answers)) {
        if (allowed.has(questionId as never)) subset[questionId] = answer;
      }
      const submitRes = await options.extras.submitPractice({
        attemptId: startRes.data.attemptId,
        answers: subset,
      });
      if (!submitRes.ok) return submitRes;
      return {
        ok: true,
        data: {
          percent: submitRes.data.percent,
          score: submitRes.data.score,
          maxScore: submitRes.data.maxScore,
          outcomes: submitRes.data.outcomes,
        },
      };
    },
  } as PracticeScreenRepository;
}
