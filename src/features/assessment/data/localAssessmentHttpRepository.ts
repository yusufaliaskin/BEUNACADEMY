import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CanonicalQuizSubmission,
  ClientAttemptId,
  FinalAssessmentDetailDto,
  FinalAssessmentSummaryDto,
  FinalAttemptReceiptDto,
  FinalAttemptSummaryDto,
  ImageRegionPrompt,
  PublicOptionDto,
  PublicQuestionDto,
  QuestionGradingOutcome,
  QuizAnswerPayload,
  QuizDetailDto,
  QuizDraft,
  QuizId,
  QuizSummaryDto,
  SubmitQuizOutcome,
  UserId,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import type { AssessmentRepository, FinalAssessmentPort } from '@/contracts/repositories';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import {
  createMemoryQuizDraftPort,
  type QuizDraftPort,
} from '@/features/assessment/data/supabaseAssessmentRepository';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface LocalAssessmentHttpRepositoryOptions {
  readonly baseUrl?: string;
  readonly fetcher?: FetchLike;
  readonly draftPort?: QuizDraftPort;
  readonly accountScope?: AccountScopeManager;
}

const INVALID_RESPONSE = new AppError({
  code: 'UNKNOWN',
  messageKey: 'quiz.invalidResponse',
  safeMessage: 'Sınav yanıtı okunamadı.',
});
const NETWORK_ERROR = new AppError({
  code: 'NETWORK',
  messageKey: 'quiz.localUnavailable',
  safeMessage: 'Yerel sınav servisine şu anda ulaşılamıyor.',
});
const OPERATION_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function integer(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

function numberInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function appError(code: ConstructorParameters<typeof AppError>[0]['code'], messageKey: string, safeMessage: string): AppError {
  return new AppError({ code, messageKey, safeMessage, retryable: false });
}

function mapHttpError(status: number): AppError {
  if (status === 401) return appError('AUTH_REQUIRED', 'quiz.sessionRequired', 'Bu işlem için öğrenci oturumu gerekli.');
  if (status === 403) return appError('FORBIDDEN', 'quiz.accessDenied', 'Bu sınava erişim izniniz yok.');
  if (status === 404) return appError('NOT_FOUND', 'quiz.notFound', 'Sınav bulunamadı.');
  if (status === 409) return appError('CONFLICT', 'quiz.attemptConflict', 'Sınav gönderimi mevcut denemeyle çakışıyor.');
  if (status === 429) return appError('RATE_LIMIT', 'quiz.rateLimited', 'Çok sık işlem yapıldı. Biraz sonra yeniden deneyin.');
  return status >= 500 ? NETWORK_ERROR : INVALID_RESPONSE;
}

function parseOption(value: unknown, questionId: string): PublicOptionDto | null {
  if (!isRecord(value) || !nonEmpty(value.id) || value.questionId !== questionId ||
      typeof value.label !== 'string' || !integer(value.position)) return null;
  return { id: value.id, questionId, label: value.label, position: value.position };
}

function parseOptions(value: unknown, questionId: string): PublicOptionDto[] | null {
  if (!Array.isArray(value)) return null;
  const options: PublicOptionDto[] = [];
  for (const raw of value) {
    const option = parseOption(raw, questionId);
    if (!option) return null;
    options.push(option);
  }
  return options;
}

function parseSummary(value: unknown, quizId: string): QuizSummaryDto | null {
  if (!isRecord(value) || value.id !== quizId || !nonEmpty(value.courseId) || typeof value.title !== 'string' ||
      !nullableString(value.lessonId) || !nullableString(value.description) || !integer(value.version, 1) ||
      !integer(value.questionCount) || !integer(value.passPercent) || value.passPercent > 100 ||
      !integer(value.xpReward) || !integer(value.position) ||
      !(value.timeLimitSeconds === null || integer(value.timeLimitSeconds, 1))) return null;
  return {
    id: value.id,
    lessonId: value.lessonId,
    courseId: value.courseId,
    title: value.title,
    description: value.description,
    version: value.version,
    questionCount: value.questionCount,
    timeLimitSeconds: value.timeLimitSeconds,
    passPercent: value.passPercent,
    xpReward: value.xpReward,
    position: value.position,
  };
}

function parseQuestion(value: unknown, summary: QuizSummaryDto): PublicQuestionDto | null {
  if (!isRecord(value) || !nonEmpty(value.id) || value.quizId !== summary.id || value.quizVersion !== summary.version ||
      typeof value.prompt !== 'string' || !integer(value.points, 1) || !integer(value.position)) return null;
  const base = {
    id: value.id,
    quizId: summary.id,
    quizVersion: summary.version,
    prompt: value.prompt,
    points: value.points,
    position: value.position,
  };

  switch (value.type) {
    case 'single': {
      const options = parseOptions(value.options, value.id);
      if (!options || options.length === 0) return null;
      return { ...base, type: 'single', options };
    }
    case 'boolean': {
      const options = parseOptions(value.options, value.id);
      if (!options || options.length === 0) return null;
      return { ...base, type: 'boolean', options };
    }
    case 'multiple': {
      const options = parseOptions(value.options, value.id);
      if (!options || options.length === 0 || !integer(value.minSelections) || !integer(value.maxSelections)) return null;
      if (value.maxSelections < value.minSelections || value.minSelections < 1) return null;
      return { ...base, type: 'multiple', options, minSelections: value.minSelections, maxSelections: value.maxSelections };
    }
    case 'fill': {
      if (!nullableString(value.placeholder) || !integer(value.maxLength, 1) || typeof value.caseSensitive !== 'boolean' ||
          value.normalizationPolicyVersion !== 'tr-nfc-v1') return null;
      return {
        ...base,
        type: 'fill',
        placeholder: value.placeholder,
        maxLength: value.maxLength,
        caseSensitive: value.caseSensitive,
        normalizationPolicyVersion: 'tr-nfc-v1',
      };
    }
    case 'ordering': {
      const items = parseOptions(value.items, value.id);
      if (!items || items.length === 0) return null;
      return { ...base, type: 'ordering', items };
    }
    case 'matching': {
      const prompts = parseOptions(value.prompts, value.id);
      if (!prompts || prompts.length === 0 || !Array.isArray(value.targetLabels) ||
          value.targetLabels.some((label) => typeof label !== 'string')) return null;
      return { ...base, type: 'matching', prompts, targetLabels: value.targetLabels as string[] };
    }
    case 'image': {
      if (typeof value.imageUrl !== 'string' || typeof value.imageAlt !== 'string' ||
          !numberInRange(value.aspectRatio, 0, Number.MAX_SAFE_INTEGER) || value.aspectRatio === 0 ||
          (value.selectionMode !== 'point' && value.selectionMode !== 'region') || !Array.isArray(value.regions)) return null;
      const regions: ImageRegionPrompt[] = [];
      for (const raw of value.regions) {
        if (!isRecord(raw) || !nonEmpty(raw.regionId) || typeof raw.label !== 'string' ||
            (raw.shape !== 'rect' && raw.shape !== 'circle') ||
            !numberInRange(raw.xNorm, 0, 1) || !numberInRange(raw.yNorm, 0, 1) ||
            !numberInRange(raw.widthNorm, 0, 1) || !numberInRange(raw.heightNorm, 0, 1) ||
            raw.widthNorm === 0 || raw.heightNorm === 0) return null;
        const shape: ImageRegionPrompt['shape'] = raw.shape === 'circle' ? 'circle' : 'rect';
        regions.push({
          regionId: raw.regionId,
          label: raw.label,
          shape,
          xNorm: raw.xNorm,
          yNorm: raw.yNorm,
          widthNorm: raw.widthNorm,
          heightNorm: raw.heightNorm,
        });
      }
      return {
        ...base,
        type: 'image',
        imageUrl: value.imageUrl,
        imageAlt: value.imageAlt,
        aspectRatio: value.aspectRatio,
        selectionMode: value.selectionMode,
        regions,
      };
    }
    default:
      return null;
  }
}

function parseQuizDetail(value: unknown, quizId: string): QuizDetailDto | null {
  if (!isRecord(value) || !Array.isArray(value.questions)) return null;
  const summary = parseSummary(value.quiz, quizId);
  if (!summary) return null;
  const questions: PublicQuestionDto[] = [];
  for (const raw of value.questions) {
    const question = parseQuestion(raw, summary);
    if (!question) return null;
    questions.push(question);
  }
  if (questions.length === 0 || questions.length !== summary.questionCount) return null;
  return { quiz: summary, questions };
}

function parseOutcome(value: unknown): QuestionGradingOutcome | null {
  if (!isRecord(value) || !nonEmpty(value.questionId) || typeof value.correct !== 'boolean' ||
      !numberInRange(value.pointsAwarded, 0, Number.MAX_SAFE_INTEGER) || !numberInRange(value.maxPoints, 0, Number.MAX_SAFE_INTEGER) ||
      !nullableString(value.explanation)) return null;
  return {
    questionId: value.questionId,
    correct: value.correct,
    pointsAwarded: value.pointsAwarded,
    maxPoints: value.maxPoints,
    explanation: value.explanation,
  };
}

function parseReceipt(value: unknown): VerifiedQuizReceipt | null {
  if (!isRecord(value) || !nonEmpty(value.attemptId) || !nonEmpty(value.clientAttemptId) ||
      !nonEmpty(value.accountId) || !nonEmpty(value.quizId) || !integer(value.quizVersion, 1) ||
      !nonEmpty(value.requestHash) || !numberInRange(value.score, 0, Number.MAX_SAFE_INTEGER) ||
      !numberInRange(value.maxScore, 0, Number.MAX_SAFE_INTEGER) || !numberInRange(value.percent, 0, 100) ||
      !numberInRange(value.passPercent, 0, 100) || typeof value.passed !== 'boolean' ||
      !numberInRange(value.xpAwarded, 0, Number.MAX_SAFE_INTEGER) || typeof value.lessonCompleted !== 'boolean' ||
      typeof value.verifiedAt !== 'string' || !Number.isFinite(Date.parse(value.verifiedAt)) ||
      !Array.isArray(value.outcomes)) return null;
  const outcomes: QuestionGradingOutcome[] = [];
  for (const raw of value.outcomes) {
    const outcome = parseOutcome(raw);
    if (!outcome) return null;
    outcomes.push(outcome);
  }
  return {
    attemptId: value.attemptId,
    clientAttemptId: value.clientAttemptId,
    accountId: value.accountId,
    quizId: value.quizId,
    quizVersion: value.quizVersion,
    requestHash: value.requestHash,
    score: value.score,
    maxScore: value.maxScore,
    percent: value.percent,
    passPercent: value.passPercent,
    passed: value.passed,
    xpAwarded: value.xpAwarded,
    lessonCompleted: value.lessonCompleted,
    verifiedAt: value.verifiedAt,
    outcomes,
  };
}

function parseFinalSummary(value: unknown): FinalAssessmentSummaryDto | null {
  if (!isRecord(value) || !nonEmpty(value.id) || !nonEmpty(value.courseId) || typeof value.title !== 'string' ||
      !nullableString(value.description) || !integer(value.version, 1) || !integer(value.questionCount) ||
      !integer(value.passPercent) || value.passPercent > 100 ||
      !(value.timeLimitSeconds === null || integer(value.timeLimitSeconds, 1))) return null;
  return {
    id: value.id,
    courseId: value.courseId,
    title: value.title,
    description: value.description,
    version: value.version,
    questionCount: value.questionCount,
    timeLimitSeconds: value.timeLimitSeconds,
    passPercent: value.passPercent,
  };
}

function parseFinalDetail(value: unknown): FinalAssessmentDetailDto | null {
  if (!isRecord(value) || !Array.isArray(value.questions)) return null;
  const summary = parseFinalSummary(value.final);
  if (!summary) return null;
  const asQuiz: QuizSummaryDto = {
    id: summary.id,
    lessonId: null,
    courseId: summary.courseId,
    title: summary.title,
    description: summary.description,
    version: summary.version,
    questionCount: summary.questionCount,
    timeLimitSeconds: summary.timeLimitSeconds,
    passPercent: summary.passPercent,
    xpReward: 0,
    position: 1,
  };
  const questions: PublicQuestionDto[] = [];
  for (const raw of value.questions) {
    const question = parseQuestion(raw, asQuiz);
    if (!question) return null;
    questions.push(question);
  }
  if (questions.length === 0 || questions.length !== summary.questionCount) return null;
  return { final: summary, questions };
}

function parseFinalReceipt(value: unknown): FinalAttemptReceiptDto | null {
  if (!isRecord(value) || !nonEmpty(value.attemptId) || !nonEmpty(value.clientAttemptId) ||
      !nonEmpty(value.accountId) || !nonEmpty(value.finalId) || !integer(value.finalVersion, 1) ||
      !nonEmpty(value.requestHash) || !numberInRange(value.score, 0, Number.MAX_SAFE_INTEGER) ||
      !numberInRange(value.maxScore, 0, Number.MAX_SAFE_INTEGER) || !numberInRange(value.percent, 0, 100) ||
      !numberInRange(value.passPercent, 0, 100) || typeof value.passed !== 'boolean' ||
      typeof value.verifiedAt !== 'string' || !Number.isFinite(Date.parse(value.verifiedAt)) ||
      !Array.isArray(value.outcomes)) return null;
  const outcomes: QuestionGradingOutcome[] = [];
  for (const raw of value.outcomes) {
    const outcome = parseOutcome(raw);
    if (!outcome) return null;
    outcomes.push(outcome);
  }
  return {
    attemptId: value.attemptId,
    clientAttemptId: value.clientAttemptId,
    finalId: value.finalId,
    finalVersion: value.finalVersion,
    accountId: value.accountId,
    requestHash: value.requestHash,
    score: value.score,
    maxScore: value.maxScore,
    percent: value.percent,
    passPercent: value.passPercent,
    passed: value.passed,
    verifiedAt: value.verifiedAt,
    outcomes,
  };
}

function parseFinalAttemptSummary(value: unknown): FinalAttemptSummaryDto | null {
  if (!isRecord(value) || !nonEmpty(value.attemptId) || !nonEmpty(value.finalId) || !nonEmpty(value.courseId) ||
      typeof value.title !== 'string' || !numberInRange(value.percent, 0, 100) || typeof value.passed !== 'boolean' ||
      typeof value.submittedAt !== 'string' || !Number.isFinite(Date.parse(value.submittedAt))) return null;
  return {
    attemptId: value.attemptId,
    finalId: value.finalId,
    courseId: value.courseId,
    title: value.title,
    percent: value.percent,
    passed: value.passed,
    submittedAt: value.submittedAt,
  };
}

/**
 * Same-origin local authority adapter for the AssessmentRepository contract.
 * Session stays in the HttpOnly cookie; private answer keys never cross this boundary.
 */
export class LocalAssessmentHttpRepository implements AssessmentRepository, FinalAssessmentPort {
  private readonly basePath: string;
  private readonly fetcher: FetchLike;
  private readonly draftPort: QuizDraftPort;
  private readonly accountScope: AccountScopeManager;

  constructor(options: LocalAssessmentHttpRepositoryOptions = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
    this.draftPort = options.draftPort ?? createMemoryQuizDraftPort();
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    const baseUrl = options.baseUrl ?? '';
    if (baseUrl) {
      let parsed: URL;
      try {
        parsed = new URL(baseUrl);
      } catch {
        throw new Error('Local assessment URL must be loopback.');
      }
      if (parsed.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(parsed.hostname) || !parsed.port || parsed.username || parsed.password) {
        throw new Error('Local assessment URL must be loopback.');
      }
      this.basePath = parsed.origin;
    } else {
      this.basePath = '';
    }
  }

  private async request(path: string, method: 'GET' | 'POST', body?: Readonly<Record<string, unknown>>): Promise<Result<unknown>> {
    try {
      const response = await this.fetcher(`${this.basePath}${path}`, {
        method,
        headers: body ? { Accept: 'application/json', 'Content-Type': 'application/json' } : { Accept: 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
        credentials: 'same-origin',
        redirect: 'error',
      });
      if (!response.ok) return err(mapHttpError(response.status));
      const text = await response.text();
      if (text.length > 512_000) return err(INVALID_RESPONSE);
      const envelope: unknown = JSON.parse(text);
      return isRecord(envelope) && 'data' in envelope ? ok(envelope.data) : err(INVALID_RESPONSE);
    } catch {
      return err(NETWORK_ERROR);
    }
  }

  private requireAccountId(): Result<UserId> {
    const accountId = this.accountScope.getAccountId();
    if (!accountId) return err(appError('AUTH_REQUIRED', 'error.authRequired', 'Sınav işlemleri için oturum açmanız gerekiyor.'));
    return ok(accountId);
  }

  async getQuiz(quizId: QuizId): Promise<Result<QuizDetailDto>> {
    if (!nonEmpty(quizId) || !/^[A-Za-z0-9_-]{1,150}$/.test(quizId)) {
      return err(appError('VALIDATION', 'quiz.idRequired', 'Sınav kimliği geçersiz.'));
    }
    const response = await this.request(`/api/quizzes/${encodeURIComponent(quizId)}`, 'GET');
    if (!response.ok) return response;
    const detail = parseQuizDetail(response.data, quizId);
    return detail ? ok(detail) : err(INVALID_RESPONSE);
  }

  async loadDraft(quizId: QuizId, quizVersion: number): Promise<Result<QuizDraft | null>> {
    const accountId = this.requireAccountId();
    if (!accountId.ok) return accountId;
    return this.draftPort.loadDraft(accountId.data, quizId, quizVersion);
  }

  async saveDraft(draft: QuizDraft): Promise<Result<QuizDraft>> {
    const accountId = this.requireAccountId();
    if (!accountId.ok) return accountId;
    if (draft.accountId !== accountId.data) {
      return err(appError('FORBIDDEN', 'error.forbidden', 'Farklı bir hesaba ait taslak kaydedilemez.'));
    }
    return this.draftPort.saveDraft(draft);
  }

  async clearDraft(quizId: QuizId, quizVersion: number): Promise<Result<void>> {
    const accountId = this.requireAccountId();
    if (!accountId.ok) return accountId;
    return this.draftPort.clearDraft(accountId.data, quizId, quizVersion);
  }

  async submitQuiz(submission: CanonicalQuizSubmission): Promise<Result<SubmitQuizOutcome>> {
    if (!nonEmpty(submission.quizId) || !nonEmpty(submission.clientAttemptId) || !nonEmpty(submission.requestHash)) {
      return err(appError('VALIDATION', 'quiz.invalidSubmissionKey', 'Deneme kimliği ve doğrulama özeti gereklidir.'));
    }
    if (!OPERATION_ID_PATTERN.test(submission.clientAttemptId)) {
      return err(appError('VALIDATION', 'quiz.invalidSubmissionKey', 'Deneme kimliği geçersiz.'));
    }
    const expectedHash = computeQuizRequestHash({
      quizId: submission.quizId,
      quizVersion: submission.quizVersion,
      answers: submission.answers,
    });
    if (expectedHash !== submission.requestHash) {
      return err(appError('VALIDATION', 'quiz.hashMismatch', 'Sınav gönderim özeti doğrulanamadı.'));
    }
    const response = await this.request(`/api/quizzes/${encodeURIComponent(submission.quizId)}/attempts`, 'POST', {
      operationId: submission.clientAttemptId,
      quizVersion: submission.quizVersion,
      requestHash: submission.requestHash,
      answers: submission.answers,
    });
    if (!response.ok) return response;
    if (!isRecord(response.data) || response.data.status !== 'VERIFIED') return err(INVALID_RESPONSE);
    const receipt = parseReceipt(response.data.receipt);
    if (!receipt || receipt.clientAttemptId !== submission.clientAttemptId ||
        receipt.accountId !== submission.accountId || receipt.quizId !== submission.quizId ||
        receipt.quizVersion !== submission.quizVersion || receipt.requestHash !== submission.requestHash) {
      return err(INVALID_RESPONSE);
    }
    const outcome: SubmitQuizOutcome = { status: 'VERIFIED', receipt };
    return ok(outcome);
  }

  /**
   * Practice attempt over a subset of the current quiz revision. Grades only the
   * requested question ids and never awards lesson completion or XP.
   */
  async submitPracticeAttempt(input: {
    readonly quizId: QuizId;
    readonly clientAttemptId: ClientAttemptId;
    readonly quizVersion: number;
    readonly requestHash: string;
    readonly answers: Readonly<Record<string, QuizAnswerPayload>>;
    readonly questionIds: readonly string[];
  }): Promise<Result<VerifiedQuizReceipt>> {
    if (!nonEmpty(input.quizId) || !OPERATION_ID_PATTERN.test(input.clientAttemptId)) {
      return err(appError('VALIDATION', 'quiz.invalidSubmissionKey', 'Deneme kimliği geçersiz.'));
    }
    if (!Array.isArray(input.questionIds) || input.questionIds.length === 0 ||
        input.questionIds.some((id) => !/^[A-Za-z0-9_-]{1,150}$/.test(id))) {
      return err(appError('VALIDATION', 'quiz.practiceEmpty', 'Tekrar çalışılacak soru bulunamadı.'));
    }
    const expectedHash = computeQuizRequestHash({
      quizId: input.quizId,
      quizVersion: input.quizVersion,
      answers: input.answers,
    });
    if (expectedHash !== input.requestHash) {
      return err(appError('VALIDATION', 'quiz.hashMismatch', 'Sınav gönderim özeti doğrulanamadı.'));
    }
    const response = await this.request(`/api/quizzes/${encodeURIComponent(input.quizId)}/practice-attempts`, 'POST', {
      operationId: input.clientAttemptId,
      quizVersion: input.quizVersion,
      requestHash: input.requestHash,
      answers: input.answers,
      questionIds: input.questionIds,
    });
    if (!response.ok) {
      if (response.error.code === 'CONFLICT') {
        return err(appError('CONFLICT', 'quiz.practiceStale', 'Sınav içeriği güncellendi. Güncel değerlendirmeyi açın.'));
      }
      return response;
    }
    if (!isRecord(response.data) || response.data.status !== 'VERIFIED') return err(INVALID_RESPONSE);
    const receipt = parseReceipt(response.data.receipt);
    if (!receipt || receipt.clientAttemptId !== input.clientAttemptId || receipt.quizId !== input.quizId ||
        receipt.quizVersion !== input.quizVersion || receipt.requestHash !== input.requestHash) {
      return err(INVALID_RESPONSE);
    }
    return ok(receipt);
  }

  async readReceipt(clientAttemptId: ClientAttemptId): Promise<Result<VerifiedQuizReceipt | null>> {
    if (!nonEmpty(clientAttemptId) || !OPERATION_ID_PATTERN.test(clientAttemptId)) return ok(null);
    const accountId = this.requireAccountId();
    if (!accountId.ok) return accountId;
    const response = await this.request(`/api/quiz-attempts/${encodeURIComponent(clientAttemptId)}`, 'GET');
    if (!response.ok) return response;
    if (response.data === null) return ok(null);
    const receipt = parseReceipt(response.data);
    if (!receipt || receipt.accountId !== accountId.data || receipt.clientAttemptId !== clientAttemptId) return ok(null);
    return ok(receipt);
  }

  async getCourseFinal(courseId: string): Promise<Result<FinalAssessmentDetailDto | null>> {
    if (!nonEmpty(courseId) || !/^[A-Za-z0-9_-]{1,150}$/.test(courseId)) {
      return err(appError('VALIDATION', 'final.courseRequired', 'Kurs kimliği geçersiz.'));
    }
    const response = await this.request(`/api/courses/${encodeURIComponent(courseId)}/final`, 'GET');
    if (!response.ok) {
      if (response.error.code === 'NOT_FOUND') return ok(null);
      return response;
    }
    if (response.data === null) return ok(null);
    const detail = parseFinalDetail(response.data);
    return detail && detail.final.courseId === courseId ? ok(detail) : err(INVALID_RESPONSE);
  }

  async submitFinalAttempt(input: {
    readonly finalId: string;
    readonly finalVersion: number;
    readonly clientAttemptId: ClientAttemptId;
    readonly requestHash: string;
    readonly answers: Readonly<Record<string, QuizAnswerPayload>>;
  }): Promise<Result<FinalAttemptReceiptDto>> {
    if (!nonEmpty(input.finalId) || !OPERATION_ID_PATTERN.test(input.clientAttemptId) || !nonEmpty(input.requestHash)) {
      return err(appError('VALIDATION', 'final.invalidSubmissionKey', 'Deneme kimliği ve doğrulama özeti gereklidir.'));
    }
    const expectedHash = computeQuizRequestHash({
      quizId: input.finalId,
      quizVersion: input.finalVersion,
      answers: input.answers,
    });
    if (expectedHash !== input.requestHash) {
      return err(appError('VALIDATION', 'final.hashMismatch', 'Final gönderim özeti doğrulanamadı.'));
    }
    const response = await this.request(`/api/finals/${encodeURIComponent(input.finalId)}/attempts`, 'POST', {
      operationId: input.clientAttemptId,
      finalVersion: input.finalVersion,
      requestHash: input.requestHash,
      answers: input.answers,
    });
    if (!response.ok) return response;
    if (!isRecord(response.data) || response.data.status !== 'VERIFIED') return err(INVALID_RESPONSE);
    const receipt = parseFinalReceipt(response.data.receipt);
    if (!receipt || receipt.clientAttemptId !== input.clientAttemptId || receipt.finalId !== input.finalId ||
        receipt.finalVersion !== input.finalVersion || receipt.requestHash !== input.requestHash) {
      return err(INVALID_RESPONSE);
    }
    return ok(receipt);
  }

  async readFinalReceipt(clientAttemptId: ClientAttemptId): Promise<Result<FinalAttemptReceiptDto | null>> {
    if (!nonEmpty(clientAttemptId) || !OPERATION_ID_PATTERN.test(clientAttemptId)) return ok(null);
    const accountId = this.requireAccountId();
    if (!accountId.ok) return accountId;
    const response = await this.request(`/api/final-attempts/${encodeURIComponent(clientAttemptId)}`, 'GET');
    if (!response.ok) return response;
    if (response.data === null) return ok(null);
    const receipt = parseFinalReceipt(response.data);
    if (!receipt || receipt.accountId !== accountId.data || receipt.clientAttemptId !== clientAttemptId) return ok(null);
    return ok(receipt);
  }

  async listMyFinalAttempts(): Promise<Result<readonly FinalAttemptSummaryDto[]>> {
    const accountId = this.requireAccountId();
    if (!accountId.ok) return accountId;
    const response = await this.request('/api/me/final-attempts', 'GET');
    if (!response.ok) return response;
    if (!Array.isArray(response.data)) return err(INVALID_RESPONSE);
    const items: FinalAttemptSummaryDto[] = [];
    for (const raw of response.data) {
      const item = parseFinalAttemptSummary(raw);
      if (!item) return err(INVALID_RESPONSE);
      items.push(item);
    }
    return ok(items);
  }
}

export function createLocalAssessmentHttpRepository(
  options: LocalAssessmentHttpRepositoryOptions = {},
): LocalAssessmentHttpRepository {
  return new LocalAssessmentHttpRepository(options);
}