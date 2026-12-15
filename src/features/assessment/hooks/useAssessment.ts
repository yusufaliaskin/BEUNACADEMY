import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type {
  ClientAttemptId,
  QuestionId,
  QuizAnswerPayload,
  QuizDetailDto,
  QuizId,
  UserId,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import type { AssessmentRepository } from '@/contracts/repositories';
import { usePersonalQueryEnabled } from '@/features/learning/hooks/useAccountQueryScope';
import {
  applyPendingRemote,
  applySubmitFailure,
  applyVerifiedReceipt,
  clearAttemptAnswer,
  createAttemptSnapshot,
  lockAttemptForSubmit,
  retryAttemptFromError,
  setAttemptAnswer,
  snapshotToDraft,
  startNewAttempt,
  type AttemptSnapshot,
} from '@/features/assessment/domain/attemptStateMachine';

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) {
    throw result.error;
  }
  return result.data;
}

export function assessmentQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return {
    quiz: (quizId: QuizId) => ['account', scope, 'assessment', 'quiz', quizId] as const,
    receipt: (clientAttemptId: ClientAttemptId) =>
      ['account', scope, 'assessment', 'receipt', clientAttemptId] as const,
  };
}

/** Queries a public QuizDetailDto (zero answer keys) scoped to the active account. */
export function useQuiz(
  repo: AssessmentRepository,
  accountId: UserId | null,
  quizId: QuizId,
) {
  const queryEnabled = usePersonalQueryEnabled(accountId, quizId.trim().length > 0);
  return useQuery<QuizDetailDto, AppError>({
    queryKey: assessmentQueryKeys(accountId).quiz(quizId),
    queryFn: async () => unwrapResult(await repo.getQuiz(quizId)),
    enabled: queryEnabled,
    staleTime: 60_000,
  });
}

export interface UseQuizAttemptOptions {
  readonly pollIntervalMs?: number;
  readonly maxPollAttempts?: number;
  readonly onVerified?: (receipt: VerifiedQuizReceipt) => void;
}

/**
 * Manages the full quiz attempt lifecycle: durable draft load/save, answer edits/deletes,
 * double-tap guard, immutable payload + requestHash lock before submit, lost-response
 * `readReceipt` polling, and gamification cache invalidation on verified completion.
 */
export function useQuizAttempt(
  repo: AssessmentRepository,
  accountId: UserId | null,
  quiz: QuizDetailDto | null | undefined,
  options: UseQuizAttemptOptions = {},
) {
  const pollIntervalMs = options.pollIntervalMs ?? 2_000;
  const maxPollAttempts = options.maxPollAttempts ?? 5;

  const [snapshot, setSnapshot] = useState<AttemptSnapshot | null>(null);
  const [restoredKey, setRestoredKey] = useState<string | null>(null);
  const [draftBannerState, setDraftBannerState] = useState<'write_failed' | 'quarantined' | null>(null);
  const snapshotRef = useRef<AttemptSnapshot | null>(null);
  const submittingGuardRef = useRef<boolean>(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePollRef = useRef<(attemptNumber: number) => void>(() => {});

  const currentKey = accountId && quiz ? `${accountId}::${quiz.quiz.id}::${quiz.quiz.version}` : null;

  const persistDraft = useCallback(async (snap: AttemptSnapshot): Promise<Result<unknown>> => {
    const draftRes = await repo.saveDraft(snapshotToDraft(snap));
    setDraftBannerState(draftRes.ok ? null : 'write_failed');
    return draftRes;
  }, [repo]);

  const retryDraftSave = useCallback(async () => {
    const current = snapshotRef.current;
    if (!current) return;
    await persistDraft(current);
  }, [persistDraft]);

  const updateSnapshot = useCallback((next: AttemptSnapshot | null) => {
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    stopPolling();

    if (!accountId || !quiz || !currentKey) {
      snapshotRef.current = null;
      return () => {
        active = false;
        stopPolling();
      };
    }

    void repo.loadDraft(quiz.quiz.id, quiz.quiz.version).then((res) => {
      if (!active) return;
      setDraftBannerState(
        res.ok
          ? null
          : res.error.causeCode === 'DRAFT_QUARANTINED'
            ? 'quarantined'
            : 'write_failed',
      );
      const restored = createAttemptSnapshot({
        accountId,
        quiz,
        draft: res.ok ? res.data : null,
      });
      updateSnapshot(restored);
      setRestoredKey(currentKey);
    });

    return () => {
      active = false;
      stopPolling();
    };
  }, [accountId, currentKey, quiz, repo, stopPolling, updateSnapshot]);

  const setAnswer = useCallback(
    async (questionId: QuestionId, answer: QuizAnswerPayload): Promise<Result<AttemptSnapshot> | null> => {
      const current = snapshotRef.current;
      if (!current || !quiz) return null;
      const res = setAttemptAnswer(current, quiz, questionId, answer);
      if (!res.ok) return res;
      updateSnapshot(res.data);
      await persistDraft(res.data);
      return res;
    },
    [persistDraft, quiz, updateSnapshot],
  );

  const clearAnswer = useCallback(
    async (questionId: QuestionId): Promise<Result<AttemptSnapshot> | null> => {
      const current = snapshotRef.current;
      if (!current || !quiz) return null;
      const res = clearAttemptAnswer(current, quiz, questionId);
      if (!res.ok) return res;
      updateSnapshot(res.data);
      await persistDraft(res.data);
      return res;
    },
    [persistDraft, quiz, updateSnapshot],
  );

  const checkReceiptOnce = useCallback(async (): Promise<AttemptSnapshot | null> => {
    const current = snapshotRef.current;
    if (!current) return null;

    const receiptRes = await repo.readReceipt(current.clientAttemptId);
    if (receiptRes.ok && receiptRes.data) {
      const verifiedRes = applyVerifiedReceipt(current, receiptRes.data);
      if (verifiedRes.ok) {
        updateSnapshot(verifiedRes.data);
        await repo.clearDraft(current.quizId, current.quizVersion);
        options.onVerified?.(receiptRes.data);
        return verifiedRes.data;
      }
      const rejected = applySubmitFailure(current, verifiedRes.error);
      updateSnapshot(rejected);
      await persistDraft(rejected);
      return rejected;
    }
    return null;
  }, [options, persistDraft, repo, updateSnapshot]);

  const schedulePoll = useCallback(
    (attemptNumber: number) => {
      stopPolling();
      if (attemptNumber > maxPollAttempts) return;

      pollTimerRef.current = setTimeout(() => {
        void (async () => {
          const verifiedSnap = await checkReceiptOnce();
          if (verifiedSnap) return;

          const latest = snapshotRef.current;
          if (!latest || latest.state !== 'PENDING_REMOTE' || !latest.lockedSubmission) return;

          const replayRes = await repo.submitQuiz(latest.lockedSubmission);
          if (replayRes.ok) {
            if (replayRes.data.status === 'VERIFIED') {
              const vRes = applyVerifiedReceipt(latest, replayRes.data.receipt);
              if (vRes.ok) {
                updateSnapshot(vRes.data);
                await repo.clearDraft(latest.quizId, latest.quizVersion);
                        options.onVerified?.(replayRes.data.receipt);
                return;
              }
            }
            schedulePollRef.current(attemptNumber + 1);
          } else {
            const nextSnap = applySubmitFailure(latest, replayRes.error);
            updateSnapshot(nextSnap);
            await persistDraft(nextSnap);
          }
        })();
      }, pollIntervalMs);
    },
    [
      checkReceiptOnce,
      maxPollAttempts,
      options,
      persistDraft,
      pollIntervalMs,
      repo,
      stopPolling,
      updateSnapshot,
    ],
  );

  useEffect(() => {
    schedulePollRef.current = schedulePoll;
  }, [schedulePoll]);

  const submit = useCallback(async (): Promise<Result<AttemptSnapshot> | null> => {
    if (submittingGuardRef.current) return null;
    const current = snapshotRef.current;
    if (!current || !quiz) return null;

    submittingGuardRef.current = true;
    try {
      const baseSnap =
        current.state === 'ERROR'
          ? (() => {
              const retried = retryAttemptFromError(current);
              return retried.ok ? retried.data : current;
            })()
          : current;

      const lockRes = lockAttemptForSubmit(baseSnap, quiz);
      if (!lockRes.ok) {
        return lockRes;
      }

      updateSnapshot(lockRes.data.snapshot);
      await persistDraft(lockRes.data.snapshot);

      const submitRes = await repo.submitQuiz(lockRes.data.submission);
      if (submitRes.ok) {
        if (submitRes.data.status === 'VERIFIED') {
          const verifiedRes = applyVerifiedReceipt(lockRes.data.snapshot, submitRes.data.receipt);
          if (verifiedRes.ok) {
            updateSnapshot(verifiedRes.data);
            await repo.clearDraft(quiz.quiz.id, quiz.quiz.version);
                options.onVerified?.(submitRes.data.receipt);
            return verifiedRes;
          }
          const rej = applySubmitFailure(lockRes.data.snapshot, verifiedRes.error);
          updateSnapshot(rej);
          await persistDraft(rej);
          return { ok: true, data: rej };
        }

        const pendingSnap = applyPendingRemote(lockRes.data.snapshot);
        updateSnapshot(pendingSnap);
        await persistDraft(pendingSnap);
        schedulePoll(1);
        return { ok: true, data: pendingSnap };
      }

      const failedSnap = applySubmitFailure(lockRes.data.snapshot, submitRes.error);
      updateSnapshot(failedSnap);
      await persistDraft(failedSnap);
      if (failedSnap.state === 'PENDING_REMOTE') {
        schedulePoll(1);
      }
      return { ok: true, data: failedSnap };
    } finally {
      submittingGuardRef.current = false;
    }
  }, [options, persistDraft, quiz, repo, schedulePoll, updateSnapshot]);

  const resetForNewAttempt = useCallback(
    async (newClientAttemptId?: ClientAttemptId): Promise<Result<AttemptSnapshot> | null> => {
      const current = snapshotRef.current;
      if (!current || !quiz) return null;
      stopPolling();
      const nextRes = startNewAttempt(current, quiz, newClientAttemptId);
      if (!nextRes.ok) return nextRes;
      updateSnapshot(nextRes.data);
      await persistDraft(nextRes.data);
      return nextRes;
    },
    [persistDraft, quiz, stopPolling, updateSnapshot],
  );

  const activeSnapshot =
    currentKey &&
    snapshot &&
    snapshot.accountId === accountId &&
    snapshot.quizId === quiz?.quiz.id &&
    snapshot.quizVersion === quiz?.quiz.version
      ? snapshot
      : null;

  const isRestoring = Boolean(currentKey && restoredKey !== currentKey);

  return {
    snapshot: activeSnapshot,
    isRestoring,
    draftWriteFailed: draftBannerState === 'write_failed',
    draftBannerState,
    retryDraftSave,
    setAnswer,
    clearAnswer,
    submit,
    checkReceiptOnce,
    resetForNewAttempt,
  };
}
