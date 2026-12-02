import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CanonicalQuizSubmission,
  ClientAttemptId,
  ImageRegionPrompt,
  PublicOptionDto,
  PublicQuestionDto,
  QuestionGradingOutcome,
  QuizDetailDto,
  QuizDraft,
  QuizId,
  QuizSummaryDto,
  SubmitQuizOutcome,
  UserId,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import type { AssessmentRepository, SyncOutboxPort } from '@/contracts/repositories';
import type { Database, Json, Tables, Views } from '@/data/supabase/database.types';
import {
  canonicalizeAnswersMap,
  computeQuizRequestHash,
} from '@/features/assessment/domain/canonicalHash';
import { sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

/** Injectable durable draft persistence port (implemented by SQLite in D3). */
export interface QuizDraftPort {
  loadDraft(accountId: UserId, quizId: QuizId, quizVersion: number): Promise<Result<QuizDraft | null>>;
  saveDraft(draft: QuizDraft): Promise<Result<QuizDraft>>;
  clearDraft(accountId: UserId, quizId: QuizId, quizVersion: number): Promise<Result<void>>;
}

export function createMemoryQuizDraftPort(): QuizDraftPort {
  const store = new Map<string, QuizDraft>();
  const keyOf = (accountId: UserId, quizId: QuizId, quizVersion: number) =>
    `${accountId}::${quizId}::v${quizVersion}`;
  return {
    async loadDraft(accountId, quizId, quizVersion) {
      return ok(store.get(keyOf(accountId, quizId, quizVersion)) ?? null);
    },
    async saveDraft(draft) {
      store.set(keyOf(draft.accountId, draft.quizId, draft.quizVersion), draft);
      return ok(draft);
    },
    async clearDraft(accountId, quizId, quizVersion) {
      store.delete(keyOf(accountId, quizId, quizVersion));
      return ok(undefined);
    },
  };
}

export interface SupabaseAssessmentRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly draftPort?: QuizDraftPort;
  readonly outbox?: SyncOutboxPort;
}

function asRecord(value: Json | unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function mapQuizSummary(row: Tables<'quizzes'>): QuizSummaryDto {
  return {
    id: row.id,
    lessonId: row.lesson_id ?? null,
    courseId: row.course_id,
    title: row.title,
    description: row.description ?? null,
    version: row.quiz_version,
    questionCount: row.question_count,
    timeLimitSeconds: row.time_limit_seconds ?? null,
    passPercent: row.pass_percent,
    xpReward: row.xp_reward,
    position: row.position,
  };
}

/** Whitelisted public option mapper — strips `is_correct` and `match_key` unconditionally. */
function mapPublicOption(row: Views<'answer_options_view'>): PublicOptionDto {
  return {
    id: row.id,
    questionId: row.question_id,
    label: row.label,
    position: row.position,
  };
}

function mapImageRegions(rawRegions: unknown): readonly ImageRegionPrompt[] {
  if (!Array.isArray(rawRegions)) return [];
  const regions: ImageRegionPrompt[] = [];
  for (const item of rawRegions) {
    const obj = asRecord(item);
    if (
      typeof obj.regionId === 'string' &&
      typeof obj.label === 'string' &&
      (obj.shape === 'rect' || obj.shape === 'circle') &&
      typeof obj.xNorm === 'number' &&
      typeof obj.yNorm === 'number' &&
      typeof obj.widthNorm === 'number' &&
      typeof obj.heightNorm === 'number'
    ) {
      regions.push({
        regionId: obj.regionId,
        label: obj.label,
        shape: obj.shape,
        xNorm: obj.xNorm,
        yNorm: obj.yNorm,
        widthNorm: obj.widthNorm,
        heightNorm: obj.heightNorm,
      });
    }
  }
  return regions;
}

function normalizeQuestionType(
  rawType: Tables<'questions'>['type'],
): PublicQuestionDto['type'] {
  if (rawType === 'multi') return 'multiple';
  if (rawType === 'truefalse') return 'boolean';
  return rawType;
}

type PublicQuestionRow = Pick<
  Tables<'questions'>,
  'id' | 'quiz_id' | 'type' | 'prompt' | 'payload_json' | 'points' | 'position'
>;

function mapPublicQuestion(
  row: PublicQuestionRow,
  quizVersion: number,
  options: readonly PublicOptionDto[],
): PublicQuestionDto {
  const payload = asRecord(row.payload_json);
  const canonicalType = normalizeQuestionType(row.type);
  const base = {
    id: row.id,
    quizId: row.quiz_id,
    quizVersion,
    prompt: row.prompt,
    points: row.points,
    position: row.position,
  };

  switch (canonicalType) {
    case 'single':
      return { ...base, type: 'single', options };
    case 'boolean':
      return { ...base, type: 'boolean', options };
    case 'multiple': {
      const minRaw = typeof payload.minSelections === 'number' ? Math.trunc(payload.minSelections) : 1;
      const maxRaw =
        typeof payload.maxSelections === 'number'
          ? Math.trunc(payload.maxSelections)
          : Math.max(1, options.length);
      const minSelections = Math.max(1, minRaw);
      const maxSelections = Math.max(minSelections, maxRaw);
      return {
        ...base,
        type: 'multiple',
        options,
        minSelections,
        maxSelections,
      };
    }
    case 'fill':
      return {
        ...base,
        type: 'fill',
        placeholder: typeof payload.placeholder === 'string' ? payload.placeholder : null,
        maxLength:
          typeof payload.maxLength === 'number' && payload.maxLength > 0
            ? Math.trunc(payload.maxLength)
            : 500,
        caseSensitive: Boolean(payload.caseSensitive),
        normalizationPolicyVersion: 'tr-nfc-v1',
      };
    case 'ordering':
      return {
        ...base,
        type: 'ordering',
        items: options,
      };
    case 'matching':
      return {
        ...base,
        type: 'matching',
        prompts: options,
        targetLabels: asStringArray(payload.matchOptions),
      };
    case 'image': {
      const selectionMode = payload.selectionMode === 'point' ? 'point' : 'region';
      const safeImageUrl =
        sanitizeMediaUri(typeof payload.imageUrl === 'string' ? payload.imageUrl : null) ?? '';
      return {
        ...base,
        type: 'image',
        imageUrl: safeImageUrl,
        imageAlt: typeof payload.imageAlt === 'string' ? payload.imageAlt : '',
        aspectRatio:
          typeof payload.aspectRatio === 'number' && payload.aspectRatio > 0
            ? payload.aspectRatio
            : 16 / 9,
        selectionMode,
        regions: selectionMode === 'region' ? mapImageRegions(payload.regions) : [],
      };
    }
  }
}

function parseGradingOutcomes(raw: unknown): readonly QuestionGradingOutcome[] {
  if (!Array.isArray(raw)) return [];
  const outcomes: QuestionGradingOutcome[] = [];
  for (const item of raw) {
    const obj = asRecord(item);
    if (typeof obj.questionId === 'string') {
      outcomes.push({
        questionId: obj.questionId,
        correct: Boolean(obj.correct),
        pointsAwarded: typeof obj.pointsAwarded === 'number' ? obj.pointsAwarded : 0,
        maxPoints: typeof obj.maxPoints === 'number' ? obj.maxPoints : 0,
        explanation: typeof obj.explanation === 'string' ? obj.explanation : null,
      });
    }
  }
  return outcomes;
}

function parseVerifiedReceipt(raw: unknown): VerifiedQuizReceipt | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.attemptId !== 'string' ||
    typeof obj.clientAttemptId !== 'string' ||
    typeof obj.accountId !== 'string' ||
    typeof obj.quizId !== 'string' ||
    typeof obj.quizVersion !== 'number' ||
    typeof obj.requestHash !== 'string'
  ) {
    return null;
  }

  return {
    attemptId: obj.attemptId,
    clientAttemptId: obj.clientAttemptId,
    accountId: obj.accountId,
    quizId: obj.quizId,
    quizVersion: obj.quizVersion,
    requestHash: obj.requestHash,
    score: typeof obj.score === 'number' ? obj.score : 0,
    maxScore: typeof obj.maxScore === 'number' ? obj.maxScore : 0,
    percent: typeof obj.percent === 'number' ? obj.percent : 0,
    passPercent: typeof obj.passPercent === 'number' ? obj.passPercent : 70,
    passed: Boolean(obj.passed),
    xpAwarded: typeof obj.xpAwarded === 'number' ? obj.xpAwarded : 0,
    lessonCompleted: Boolean(obj.lessonCompleted),
    verifiedAt: typeof obj.verifiedAt === 'string' ? obj.verifiedAt : '',
    outcomes: parseGradingOutcomes(obj.outcomes),
  };
}

/**
 * Supabase-backed AssessmentRepository enforcing zero answer-key exposure,
 * legacy Web question-type normalization, durable draft persistence, double-tap
 * coalescing, altered-payload rejection, and lost-response receipt replay.
 */
export class SupabaseAssessmentRepository implements AssessmentRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
  private readonly draftPort: QuizDraftPort;
  private readonly outbox?: SyncOutboxPort;

  private readonly inFlightSubmissions = new Map<
    string,
    { readonly requestHash: string; readonly promise: Promise<Result<SubmitQuizOutcome>> }
  >();
  private readonly verifiedSubmissions = new Map<
    string,
    { readonly requestHash: string; readonly outcome: SubmitQuizOutcome }
  >();

  constructor(options: SupabaseAssessmentRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    this.draftPort = options.draftPort ?? createMemoryQuizDraftPort();
    this.outbox = options.outbox;
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    if (this.injectedClient) {
      return ok(this.injectedClient);
    }
    return getSupabaseClient();
  }

  private isStale(epoch: number, signal: AbortSignal): boolean {
    return signal.aborted || epoch !== this.accountScope.getEpoch();
  }

  private abortedResult<T>(): Result<T> {
    return err(
      new AppError({
        code: 'NETWORK',
        messageKey: 'error.aborted',
        safeMessage: 'İstek hesap değişikliği nedeniyle iptal edildi.',
        retryable: false,
        causeCode: 'ABORT_ERR',
      }),
    );
  }

  private async requireUserId(client: SupabaseClient<Database>): Promise<Result<UserId>> {
    const { data, error } = await client.auth.getSession();
    if (error) {
      return err(mapSupabaseError(error));
    }
    const uid = data.session?.user?.id ?? null;
    if (!uid) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Sınav işlemleri için oturum açmanız gerekiyor.',
          retryable: false,
          causeCode: '28000',
        }),
      );
    }
    return ok(uid);
  }

  async getQuiz(quizId: QuizId): Promise<Result<QuizDetailDto>> {
    if (!quizId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'quiz.idRequired',
          safeMessage: 'Sınav kimliği gereklidir.',
          causeCode: 'QUIZ_ID_EMPTY',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();

    try {
      const { data: quizRow, error: quizErr } = await client
        .from('quizzes')
        .select('*')
        .eq('id', quizId)
        .maybeSingle();

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (quizErr) {
        const mapped = mapSupabaseError(quizErr);
        logSafeError(mapped);
        return err(mapped);
      }
      if (!quizRow) {
        return err(
          new AppError({
            code: 'NOT_FOUND',
            messageKey: 'quiz.notFound',
            safeMessage: 'Sınav bulunamadı.',
            causeCode: 'quiz_not_found',
          }),
        );
      }

      const [courseRes, questionsRes] = await Promise.all([
        client.from('courses').select('id, published').eq('id', quizRow.course_id).maybeSingle(),
        client
          .from('questions')
          .select('id, quiz_id, type, prompt, payload_json, points, position')
          .eq('quiz_id', quizRow.id)
          .order('position', { ascending: true }),
      ]);

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (courseRes.error) {
        const mapped = mapSupabaseError(courseRes.error);
        logSafeError(mapped);
        return err(mapped);
      }
      if (!courseRes.data || !courseRes.data.published) {
        return err(
          new AppError({
            code: 'NOT_FOUND',
            messageKey: 'quiz.notFound',
            safeMessage: 'Sınav bulunamadı veya yayında değil.',
            causeCode: 'quiz_not_found',
          }),
        );
      }
      if (questionsRes.error) {
        const mapped = mapSupabaseError(questionsRes.error);
        logSafeError(mapped);
        return err(mapped);
      }

      const questionRows = questionsRes.data ?? [];
      const optionQuestionIds = questionRows
        .filter((q) => q.type !== 'fill' && q.type !== 'image')
        .map((q) => q.id);

      const optionsByQuestion = new Map<string, PublicOptionDto[]>();
      if (optionQuestionIds.length > 0) {
        // Strictly read from answer_options_view (never answer_options)
        const { data: optRows, error: optErr } = await client
          .from('answer_options_view')
          .select('id, question_id, label, position')
          .in('question_id', optionQuestionIds)
          .order('position', { ascending: true });

        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (optErr) {
          const mapped = mapSupabaseError(optErr);
          logSafeError(mapped);
          return err(mapped);
        }

        for (const optRow of optRows ?? []) {
          const list = optionsByQuestion.get(optRow.question_id) ?? [];
          list.push(mapPublicOption(optRow));
          optionsByQuestion.set(optRow.question_id, list);
        }
      }

      const questions = questionRows.map((qRow) =>
        mapPublicQuestion(
          qRow,
          quizRow.quiz_version,
          optionsByQuestion.get(qRow.id) ?? [],
        ),
      );

      return ok({
        quiz: mapQuizSummary(quizRow),
        questions,
      });
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async loadDraft(quizId: QuizId, quizVersion: number): Promise<Result<QuizDraft | null>> {
    const accountId = this.accountScope.getAccountId();
    if (!accountId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Taslak okumak için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    return this.draftPort.loadDraft(accountId, quizId, quizVersion);
  }

  async saveDraft(draft: QuizDraft): Promise<Result<QuizDraft>> {
    const accountId = this.accountScope.getAccountId();
    if (!accountId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Taslak kaydetmek için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    if (draft.accountId !== accountId) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'error.forbidden',
          safeMessage: 'Farklı bir hesaba ait taslak kaydedilemez.',
          causeCode: '42501',
        }),
      );
    }
    return this.draftPort.saveDraft(draft);
  }

  async clearDraft(quizId: QuizId, quizVersion: number): Promise<Result<void>> {
    const accountId = this.accountScope.getAccountId();
    if (!accountId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Taslak temizlemek için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    return this.draftPort.clearDraft(accountId, quizId, quizVersion);
  }

  async submitQuiz(submission: CanonicalQuizSubmission): Promise<Result<SubmitQuizOutcome>> {
    if (!submission.clientAttemptId.trim() || !submission.requestHash.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'quiz.invalidSubmissionKey',
          safeMessage: 'Deneme kimliği ve doğrulama özeti gereklidir.',
          causeCode: 'invalid_client_attempt_id',
        }),
      );
    }

    const expectedHash = computeQuizRequestHash({
      quizId: submission.quizId,
      quizVersion: submission.quizVersion,
      answers: submission.answers,
    });
    if (expectedHash !== submission.requestHash) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'quiz.hashMismatch',
          safeMessage: 'Sınav gönderim özeti doğrulanamadı.',
          causeCode: 'payload_mismatch',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const accountId = userRes.data;
    if (submission.accountId !== accountId) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'error.forbidden',
          safeMessage: 'Oturum sahibi ile deneme hesabı eşleşmiyor.',
          causeCode: '42501',
        }),
      );
    }

    const attemptKey = `${accountId}::${submission.clientAttemptId}`;
    const cachedVerified = this.verifiedSubmissions.get(attemptKey);
    if (cachedVerified) {
      if (cachedVerified.requestHash !== submission.requestHash) {
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'quiz.payloadConflict',
            safeMessage: 'Aynı deneme kimliği farklı yanıtlarla gönderilemez.',
            retryable: false,
            causeCode: 'attempt_payload_conflict',
          }),
        );
      }
      return ok(cachedVerified.outcome);
    }

    const inFlight = this.inFlightSubmissions.get(attemptKey);
    if (inFlight) {
      if (inFlight.requestHash !== submission.requestHash) {
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'quiz.payloadConflict',
            safeMessage: 'Aynı deneme kimliği farklı yanıtlarla gönderilemez.',
            retryable: false,
            causeCode: 'attempt_payload_conflict',
          }),
        );
      }
      return inFlight.promise;
    }

    const canonicalAnswers = canonicalizeAnswersMap(submission.answers);
    const promise = (async (): Promise<Result<SubmitQuizOutcome>> => {
      try {
        const { data, error } = await client.rpc('submit_quiz_verified', {
          p_quiz_id: submission.quizId,
          p_quiz_version: submission.quizVersion,
          p_client_attempt_id: submission.clientAttemptId,
          p_request_hash: submission.requestHash,
          p_answers: canonicalAnswers as unknown as Json,
        });

        if (this.isStale(epoch, signal)) return this.abortedResult();

        if (error) {
          const mapped = mapSupabaseError(error);
          if ((mapped.code === 'NETWORK' || mapped.code === 'UNKNOWN') && this.outbox) {
            await this.outbox.enqueue({
              operationId: submission.clientAttemptId,
              accountId,
              entityId: submission.quizId,
              kind: 'quiz_submit',
              payload: submission,
              payloadHash: submission.requestHash,
              revision: submission.quizVersion,
            });
          }
          logSafeError(mapped);
          return err(mapped);
        }

        const obj = asRecord(data);
        if (obj.status === 'PENDING_REMOTE') {
          return ok({
            status: 'PENDING_REMOTE',
            clientAttemptId:
              typeof obj.clientAttemptId === 'string'
                ? obj.clientAttemptId
                : submission.clientAttemptId,
            operationId: submission.clientAttemptId,
          });
        }

        if (obj.status === 'VERIFIED') {
          const receipt = parseVerifiedReceipt(obj.receipt);
          if (!receipt || receipt.accountId !== accountId) {
            return err(
              new AppError({
                code: 'UNKNOWN',
                messageKey: 'quiz.invalidReceipt',
                safeMessage: 'Sunucu doğrulama belgesi geçersiz.',
                causeCode: 'INVALID_RECEIPT_SHAPE',
              }),
            );
          }
          const outcome: SubmitQuizOutcome = { status: 'VERIFIED', receipt };
          this.verifiedSubmissions.set(attemptKey, {
            requestHash: submission.requestHash,
            outcome,
          });
          return ok(outcome);
        }

        return err(
          new AppError({
            code: 'UNKNOWN',
            messageKey: 'quiz.unknownOutcome',
            safeMessage: 'Sınav gönderim sonucu belirsiz. Durum kontrol ediliyor.',
            retryable: true,
            causeCode: 'UNKNOWN_SUBMIT_OUTCOME',
          }),
        );
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        if ((mapped.code === 'NETWORK' || mapped.code === 'UNKNOWN') && this.outbox) {
          await this.outbox.enqueue({
            operationId: submission.clientAttemptId,
            accountId,
            entityId: submission.quizId,
            kind: 'quiz_submit',
            payload: submission,
            payloadHash: submission.requestHash,
            revision: submission.quizVersion,
          });
        }
        logSafeError(mapped);
        return err(mapped);
      } finally {
        this.inFlightSubmissions.delete(attemptKey);
      }
    })();

    this.inFlightSubmissions.set(attemptKey, {
      requestHash: submission.requestHash,
      promise,
    });
    return promise;
  }

  async readReceipt(clientAttemptId: ClientAttemptId): Promise<Result<VerifiedQuizReceipt | null>> {
    if (!clientAttemptId.trim()) {
      return ok(null);
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    try {
      const { data, error } = await client.rpc('read_verified_receipt', {
        p_client_attempt_id: clientAttemptId,
      });

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      if (data === null || data === undefined) {
        return ok(null);
      }

      const receipt = parseVerifiedReceipt(data);
      if (!receipt || receipt.accountId !== userRes.data) {
        return ok(null);
      }

      return ok(receipt);
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
