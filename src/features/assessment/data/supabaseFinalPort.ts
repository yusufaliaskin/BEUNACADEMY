import { AppError, err, ok, type Result } from '@/contracts/errors';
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
import type { QuizDraftPort } from '@/features/assessment/data/supabaseAssessmentRepository';

/** Supabase-backed final assessment port over the 0015 final bridge RPCs. */
export function createSupabaseFinalPort(options: {
  readonly extras: SupabaseAssessmentExtrasRepository;
  readonly courseId: string;
  readonly accountId: UserId;
  readonly draftPort?: QuizDraftPort;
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
    async readFinalReceipt(attemptId): Promise<Result<FinalAttemptReceiptDto | null>> {
      return options.extras.finalReceiptByAttempt({
        attemptId,
        userId: options.accountId,
        requestHash: '0'.repeat(64) as Sha256Hex,
      });
    },
    async listMyFinalAttempts(): Promise<Result<readonly FinalAttemptSummaryDto[]>> {
      return options.extras.myFinalAttempts(options.courseId as never);
    },
    async loadDraft(quizId: QuizId, quizVersion: number): Promise<Result<QuizDraft | null>> {
      if (!options.draftPort) return ok(null);
      return options.draftPort.loadDraft(options.accountId, quizId, quizVersion);
    },
    async saveDraft(draft: QuizDraft): Promise<Result<QuizDraft>> {
      if (!options.draftPort) return ok(draft);
      if (draft.accountId !== options.accountId) {
        return err(new AppError({
          code: 'FORBIDDEN',
          messageKey: 'error.forbidden',
          safeMessage: 'Farklı bir hesaba ait taslak kaydedilemez.',
          causeCode: '42501',
        }));
      }
      return options.draftPort.saveDraft(draft);
    },
    async clearDraft(quizId: QuizId, quizVersion: number): Promise<Result<void>> {
      if (!options.draftPort) return ok(undefined);
      return options.draftPort.clearDraft(options.accountId, quizId, quizVersion);
    },
  };
}
