import { ok, type Result } from '@/contracts/errors';
import type {
  ClientAttemptId,
  FinalAssessmentDetailDto,
  FinalAttemptReceiptDto,
  FinalAttemptSummaryDto,
  QuizDraft,
  QuizId,
  Sha256Hex,
  UserId,
} from '@/contracts/models';
import type { FinalAssessmentPort } from '@/contracts/repositories';
import type { SupabaseAssessmentExtrasRepository } from '@/features/assessment/data/supabaseAssessmentExtrasRepository';

/** Supabase-backed final assessment port over the 0015 final bridge RPCs. */
export function createSupabaseFinalPort(options: {
  readonly extras: SupabaseAssessmentExtrasRepository;
  readonly courseId: string;
  readonly accountId: UserId;
}): FinalAssessmentPort {
  return {
    async getCourseFinal(_courseId): Promise<Result<FinalAssessmentDetailDto | null>> {
      const res = await options.extras.finalDetail(options.courseId as never);
      if (!res.ok) {
        const cause = String((res.error as { causeCode?: string }).causeCode ?? '');
        if (res.error.code === 'NOT_FOUND' || cause.includes('FINAL_NOT_FOUND')) return ok(null);
        return res;
      }
      return ok(res.data);
    },
    async submitFinalAttempt(input): Promise<Result<FinalAttemptReceiptDto>> {
      const start = await options.extras.startFinal({
        courseId: options.courseId as never,
        clientAttemptId: input.clientAttemptId,
      });
      if (!start.ok) return start;
      const submit = await options.extras.submitFinal({
        attemptId: start.data.attemptId,
        answers: input.answers,
      });
      if (!submit.ok) return submit;
      return ok({
        attemptId: submit.data.attemptId,
        clientAttemptId: input.clientAttemptId as ClientAttemptId,
        finalId: submit.data.finalId || input.finalId,
        finalVersion: input.finalVersion,
        accountId: options.accountId,
        requestHash: input.requestHash as Sha256Hex,
        score: submit.data.score,
        maxScore: submit.data.maxScore,
        percent: submit.data.percent,
        passPercent: submit.data.passPercent,
        passed: submit.data.passed,
        verifiedAt: submit.data.completedAt ?? new Date().toISOString(),
        outcomes: submit.data.outcomes,
      });
    },
    async readFinalReceipt(clientAttemptId): Promise<Result<FinalAttemptReceiptDto | null>> {
      return options.extras.finalReceiptByClient({
        courseId: options.courseId as never,
        clientAttemptId,
        userId: options.accountId,
        requestHash: '0'.repeat(64) as Sha256Hex,
      });
    },
    async listMyFinalAttempts(): Promise<Result<readonly FinalAttemptSummaryDto[]>> {
      return options.extras.myFinalAttempts();
    },
    async loadDraft(_quizId: QuizId, _quizVersion: number): Promise<Result<QuizDraft | null>> {
      return ok(null);
    },
  };
}
