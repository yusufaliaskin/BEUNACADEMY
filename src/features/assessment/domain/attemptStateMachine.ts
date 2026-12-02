import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CanonicalQuizSubmission,
  ClientAttemptId,
  IsoUtcTimestamp,
  QuestionId,
  QuizAnswerPayload,
  QuizAttemptState,
  QuizDetailDto,
  QuizDraft,
  QuizId,
  UserId,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import {
  canonicalizeAnswersMap,
  computeQuizRequestHash,
} from '@/features/assessment/domain/canonicalHash';
import { validateQuizSubmissionAnswers } from '@/features/assessment/domain/questionValidator';

export interface AttemptSnapshot {
  readonly accountId: UserId;
  readonly quizId: QuizId;
  readonly quizVersion: number;
  readonly clientAttemptId: ClientAttemptId;
  readonly state: QuizAttemptState;
  readonly answers: Readonly<Record<QuestionId, QuizAnswerPayload>>;
  readonly lockedSubmission: CanonicalQuizSubmission | null;
  readonly receipt: VerifiedQuizReceipt | null;
  readonly lastError: AppError | null;
  readonly updatedAt: IsoUtcTimestamp;
}

function nowIso(): IsoUtcTimestamp {
  return new Date().toISOString();
}

function generateAttemptId(): ClientAttemptId {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `att_${Date.now().toString(36)}_${rand}`;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/**
 * Creates an initial `AttemptSnapshot`, optionally restoring a durable `QuizDraft`.
 * Recomputes `DRAFT` vs `READY` for unlocked drafts and locks `lockedSubmission` when restoring
 * a `SUBMITTING` / `PENDING_REMOTE` / `ERROR` draft.
 */
export function createAttemptSnapshot(params: {
  readonly accountId: UserId;
  readonly quiz: QuizDetailDto;
  readonly clientAttemptId?: ClientAttemptId;
  readonly draft?: QuizDraft | null;
  readonly now?: IsoUtcTimestamp;
}): AttemptSnapshot {
  const timestamp = params.now ?? nowIso();
  const draft = params.draft ?? null;

  if (
    draft &&
    draft.accountId === params.accountId &&
    draft.quizId === params.quiz.quiz.id
  ) {
    const answers = canonicalizeAnswersMap(draft.answers);
    // Version mismatch on a previously locked/in-flight draft becomes terminal REJECTED
    if (draft.quizVersion !== params.quiz.quiz.version) {
      if (draft.state === 'SUBMITTING' || draft.state === 'PENDING_REMOTE' || draft.state === 'ERROR') {
        return {
          accountId: params.accountId,
          quizId: params.quiz.quiz.id,
          quizVersion: draft.quizVersion,
          clientAttemptId: draft.clientAttemptId,
          state: 'REJECTED',
          answers,
          lockedSubmission: null,
          receipt: null,
          lastError: new AppError({
            code: 'CONFLICT',
            messageKey: 'quiz.versionMismatch',
            safeMessage: 'Sınav sürümü güncellendiği için önceki gönderim geçersiz sayıldı.',
            retryable: false,
            causeCode: 'quiz_version_mismatch',
          }),
          updatedAt: timestamp,
        };
      }
      // Unlocked draft from an older version starts fresh for the new version
      return {
        accountId: params.accountId,
        quizId: params.quiz.quiz.id,
        quizVersion: params.quiz.quiz.version,
        clientAttemptId: params.clientAttemptId ?? generateAttemptId(),
        state: 'DRAFT',
        answers: {},
        lockedSubmission: null,
        receipt: null,
        lastError: null,
        updatedAt: timestamp,
      };
    }

    if (
      draft.state === 'SUBMITTING' ||
      draft.state === 'PENDING_REMOTE' ||
      draft.state === 'ERROR'
    ) {
      const requestHash = computeQuizRequestHash({
        quizId: params.quiz.quiz.id,
        quizVersion: params.quiz.quiz.version,
        answers,
      });
      const lockedSubmission = deepFreeze({
        accountId: params.accountId,
        quizId: params.quiz.quiz.id,
        quizVersion: params.quiz.quiz.version,
        clientAttemptId: draft.clientAttemptId,
        requestHash,
        answers,
      });
      return {
        accountId: params.accountId,
        quizId: params.quiz.quiz.id,
        quizVersion: params.quiz.quiz.version,
        clientAttemptId: draft.clientAttemptId,
        state: draft.state === 'SUBMITTING' ? 'PENDING_REMOTE' : draft.state,
        answers,
        lockedSubmission,
        receipt: null,
        lastError: null,
        updatedAt: draft.updatedAt,
      };
    }

    const readyCheck = validateQuizSubmissionAnswers(params.quiz, answers);
    return {
      accountId: params.accountId,
      quizId: params.quiz.quiz.id,
      quizVersion: params.quiz.quiz.version,
      clientAttemptId: draft.clientAttemptId,
      state: readyCheck.ok ? 'READY' : 'DRAFT',
      answers,
      lockedSubmission: null,
      receipt: null,
      lastError: null,
      updatedAt: draft.updatedAt,
    };
  }

  return {
    accountId: params.accountId,
    quizId: params.quiz.quiz.id,
    quizVersion: params.quiz.quiz.version,
    clientAttemptId: params.clientAttemptId ?? generateAttemptId(),
    state: 'DRAFT',
    answers: {},
    lockedSubmission: null,
    receipt: null,
    lastError: null,
    updatedAt: timestamp,
  };
}

/** Converts an `AttemptSnapshot` to a persistable `QuizDraft`. */
export function snapshotToDraft(snapshot: AttemptSnapshot): QuizDraft {
  return {
    accountId: snapshot.accountId,
    quizId: snapshot.quizId,
    quizVersion: snapshot.quizVersion,
    clientAttemptId: snapshot.clientAttemptId,
    state: snapshot.state,
    answers: snapshot.answers,
    updatedAt: snapshot.updatedAt,
  };
}

/**
 * Updates a single question answer while the attempt is unlocked (`DRAFT` | `READY`).
 * Rejects edits once `lockedSubmission` is frozen (`CONFLICT`).
 */
export function setAttemptAnswer(
  snapshot: AttemptSnapshot,
  quiz: QuizDetailDto,
  questionId: QuestionId,
  answer: QuizAnswerPayload,
  now: IsoUtcTimestamp = nowIso(),
): Result<AttemptSnapshot> {
  if (
    snapshot.lockedSubmission !== null ||
    (snapshot.state !== 'DRAFT' && snapshot.state !== 'READY')
  ) {
    return err(
      new AppError({
        code: 'CONFLICT',
        messageKey: 'quiz.attemptLocked',
        safeMessage: 'Gönderilmiş bir denemenin yanıtları değiştirilemez.',
        retryable: false,
        causeCode: 'attempt_payload_locked',
      }),
    );
  }

  const nextAnswers = {
    ...snapshot.answers,
    [questionId]: answer,
  };
  const validAll = validateQuizSubmissionAnswers(quiz, nextAnswers);

  return ok({
    ...snapshot,
    answers: nextAnswers,
    state: validAll.ok ? 'READY' : 'DRAFT',
    lastError: null,
    updatedAt: now,
  });
}

/**
 * Removes an answer while unlocked so deleted answers stay deleted across restarts.
 */
export function clearAttemptAnswer(
  snapshot: AttemptSnapshot,
  quiz: QuizDetailDto,
  questionId: QuestionId,
  now: IsoUtcTimestamp = nowIso(),
): Result<AttemptSnapshot> {
  if (
    snapshot.lockedSubmission !== null ||
    (snapshot.state !== 'DRAFT' && snapshot.state !== 'READY')
  ) {
    return err(
      new AppError({
        code: 'CONFLICT',
        messageKey: 'quiz.attemptLocked',
        safeMessage: 'Gönderilmiş bir denemenin yanıtları silinemez.',
        retryable: false,
        causeCode: 'attempt_payload_locked',
      }),
    );
  }

  const nextAnswers: Record<QuestionId, QuizAnswerPayload> = {};
  for (const [k, v] of Object.entries(snapshot.answers)) {
    if (k !== questionId) {
      nextAnswers[k] = v;
    }
  }
  const validAll = validateQuizSubmissionAnswers(quiz, nextAnswers);

  return ok({
    ...snapshot,
    answers: nextAnswers,
    state: validAll.ok ? 'READY' : 'DRAFT',
    lastError: null,
    updatedAt: now,
  });
}

/**
 * Freezes the immutable `CanonicalQuizSubmission` + SHA-256 `requestHash` + `clientAttemptId`
 * and transitions `READY -> SUBMITTING`. Replaying an already-locked attempt returns the
 * identical locked submission unless the payload hash changed (`CONFLICT`).
 */
export function lockAttemptForSubmit(
  snapshot: AttemptSnapshot,
  quiz: QuizDetailDto,
  now: IsoUtcTimestamp = nowIso(),
): Result<{ readonly snapshot: AttemptSnapshot; readonly submission: CanonicalQuizSubmission }> {
  if (snapshot.quizVersion !== quiz.quiz.version) {
    return err(
      new AppError({
        code: 'CONFLICT',
        messageKey: 'quiz.versionMismatch',
        safeMessage: 'Sınav sürümü değişti. Sayfayı yenileyip yeniden başlayın.',
        retryable: false,
        causeCode: 'quiz_version_mismatch',
      }),
    );
  }

  if (snapshot.lockedSubmission !== null) {
    const currentHash = computeQuizRequestHash({
      quizId: snapshot.quizId,
      quizVersion: snapshot.quizVersion,
      answers: snapshot.answers,
    });
    if (currentHash !== snapshot.lockedSubmission.requestHash) {
      return err(
        new AppError({
          code: 'CONFLICT',
          messageKey: 'quiz.payloadConflict',
          safeMessage: 'Kilitli deneme içeriği değiştirilemez.',
          retryable: false,
          causeCode: 'attempt_payload_conflict',
        }),
      );
    }
    if (snapshot.state === 'VERIFIED' || snapshot.state === 'REJECTED') {
      return err(
        new AppError({
          code: 'CONFLICT',
          messageKey: 'quiz.attemptCompleted',
          safeMessage: 'Bu deneme zaten sonuçlandı.',
          retryable: false,
          causeCode: 'attempt_already_terminal',
        }),
      );
    }
    return ok({
      snapshot: { ...snapshot, state: 'SUBMITTING', updatedAt: now },
      submission: snapshot.lockedSubmission,
    });
  }

  const valid = validateQuizSubmissionAnswers(quiz, snapshot.answers);
  if (!valid.ok) {
    return valid;
  }

  const canonicalAnswers = canonicalizeAnswersMap(valid.data);
  const requestHash = computeQuizRequestHash({
    quizId: snapshot.quizId,
    quizVersion: snapshot.quizVersion,
    answers: canonicalAnswers,
  });

  const submission = deepFreeze<CanonicalQuizSubmission>({
    accountId: snapshot.accountId,
    quizId: snapshot.quizId,
    quizVersion: snapshot.quizVersion,
    clientAttemptId: snapshot.clientAttemptId,
    requestHash,
    answers: canonicalAnswers,
  });

  return ok({
    snapshot: {
      ...snapshot,
      state: 'SUBMITTING',
      answers: canonicalAnswers,
      lockedSubmission: submission,
      lastError: null,
      updatedAt: now,
    },
    submission,
  });
}

/**
 * Classifies a submit or receipt-poll error:
 * - Permanent errors (`CONFLICT`, `VALIDATION`, `FORBIDDEN`, `NOT_FOUND`, `AUTH_REQUIRED` or non-retryable) -> `REJECTED` (except `AUTH_REQUIRED`? Wait: non-retryable or permanent 4xx -> `REJECTED`)
 * - Retryable transport/timeout errors from `SUBMITTING` -> `PENDING_REMOTE`
 * - Retryable transport/timeout errors from `PENDING_REMOTE` -> `ERROR`
 */
export function applySubmitFailure(
  snapshot: AttemptSnapshot,
  error: AppError,
  now: IsoUtcTimestamp = nowIso(),
): AttemptSnapshot {
  const isPermanent =
    error.code === 'CONFLICT' ||
    error.code === 'VALIDATION' ||
    error.code === 'FORBIDDEN' ||
    error.code === 'NOT_FOUND' ||
    !error.retryable;

  if (isPermanent) {
    return {
      ...snapshot,
      state: 'REJECTED',
      lastError: error,
      updatedAt: now,
    };
  }

  if (snapshot.state === 'SUBMITTING') {
    return {
      ...snapshot,
      state: 'PENDING_REMOTE',
      lastError: error,
      updatedAt: now,
    };
  }

  if (snapshot.state === 'PENDING_REMOTE' || snapshot.state === 'ERROR') {
    return {
      ...snapshot,
      state: 'ERROR',
      lastError: error,
      updatedAt: now,
    };
  }

  return {
    ...snapshot,
    state: 'ERROR',
    lastError: error,
    updatedAt: now,
  };
}

/** Transitions `SUBMITTING -> PENDING_REMOTE` when server reports `attempt_in_progress`. */
export function applyPendingRemote(
  snapshot: AttemptSnapshot,
  now: IsoUtcTimestamp = nowIso(),
): AttemptSnapshot {
  return {
    ...snapshot,
    state: 'PENDING_REMOTE',
    lastError: null,
    updatedAt: now,
  };
}

/** Transitions `ERROR -> PENDING_REMOTE` preserving the locked `clientAttemptId` + `requestHash`. */
export function retryAttemptFromError(
  snapshot: AttemptSnapshot,
  now: IsoUtcTimestamp = nowIso(),
): Result<AttemptSnapshot> {
  if (snapshot.state !== 'ERROR' || snapshot.lockedSubmission === null) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'quiz.cannotRetry',
        safeMessage: 'Bu durumdaki deneme yeniden gönderilemez.',
        retryable: false,
        causeCode: 'INVALID_RETRY_STATE',
      }),
    );
  }
  return ok({
    ...snapshot,
    state: 'PENDING_REMOTE',
    lastError: null,
    updatedAt: now,
  });
}

/** Applies a server-verified receipt, checking `clientAttemptId`, `quizId`, and `requestHash`. */
export function applyVerifiedReceipt(
  snapshot: AttemptSnapshot,
  receipt: VerifiedQuizReceipt,
  now: IsoUtcTimestamp = nowIso(),
): Result<AttemptSnapshot> {
  if (
    receipt.clientAttemptId !== snapshot.clientAttemptId ||
    receipt.quizId !== snapshot.quizId ||
    receipt.accountId !== snapshot.accountId ||
    (snapshot.lockedSubmission !== null &&
      receipt.requestHash !== snapshot.lockedSubmission.requestHash)
  ) {
    const mismatchErr = new AppError({
      code: 'CONFLICT',
      messageKey: 'quiz.receiptMismatch',
      safeMessage: 'Sunucu alındı belgesi mevcut deneme ile uyuşmuyor.',
      retryable: false,
      causeCode: 'attempt_payload_conflict',
    });
    return err(mismatchErr);
  }

  return ok({
    ...snapshot,
    state: 'VERIFIED',
    receipt,
    lastError: null,
    updatedAt: now,
  });
}

/**
 * Starts a fresh logical attempt with a new `clientAttemptId`.
 * Blocked while an attempt is actively `SUBMITTING` or `PENDING_REMOTE`.
 */
export function startNewAttempt(
  snapshot: AttemptSnapshot,
  quiz: QuizDetailDto,
  newClientAttemptId: ClientAttemptId = generateAttemptId(),
  now: IsoUtcTimestamp = nowIso(),
): Result<AttemptSnapshot> {
  if (snapshot.state === 'SUBMITTING' || snapshot.state === 'PENDING_REMOTE') {
    return err(
      new AppError({
        code: 'PENDING',
        messageKey: 'quiz.attemptInProgress',
        safeMessage: 'Devam eden sınav gönderimi tamamlanmadan yeni deneme başlatılamaz.',
        retryable: true,
        causeCode: 'attempt_in_progress',
      }),
    );
  }

  return ok({
    accountId: snapshot.accountId,
    quizId: quiz.quiz.id,
    quizVersion: quiz.quiz.version,
    clientAttemptId: newClientAttemptId,
    state: 'DRAFT',
    answers: {},
    lockedSubmission: null,
    receipt: null,
    lastError: null,
    updatedAt: now,
  });
}
