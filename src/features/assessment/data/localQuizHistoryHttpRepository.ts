import { AppError, err, ok, type Result } from '@/contracts/errors';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface QuizHistoryItem {
  readonly attemptId: string;
  readonly quizId: string;
  readonly quizVersion: number;
  readonly quizTitle: string;
  readonly courseId: string;
  readonly courseTitle: string;
  readonly lessonId: string;
  readonly percent: number;
  readonly passed: boolean;
  readonly submittedAt: string;
}

const INVALID_RESPONSE = new AppError({
  code: 'UNKNOWN',
  messageKey: 'quizHistory.invalidResponse',
  safeMessage: 'Sınav geçmişi yanıtı okunamadı.',
});
const NETWORK_ERROR = new AppError({
  code: 'NETWORK',
  messageKey: 'quizHistory.unavailable',
  safeMessage: 'Sınav geçmişine şu anda ulaşılamıyor.',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read-only quiz attempt history over the local authority. */
export class LocalQuizHistoryHttpRepository {
  private readonly fetcher: FetchLike;

  constructor(options: { readonly fetcher?: FetchLike } = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
  }

  async list(): Promise<Result<readonly QuizHistoryItem[]>> {
    try {
      const response = await this.fetcher('/api/me/quiz-attempts', {
        method: 'GET',
        credentials: 'same-origin',
        redirect: 'error',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        return err(response.status === 401
          ? new AppError({ code: 'AUTH_REQUIRED', messageKey: 'quizHistory.sessionRequired', safeMessage: 'Sınav geçmişi için giriş yapın.' })
          : NETWORK_ERROR);
      }
      const text = await response.text();
      if (text.length > 512_000) return err(INVALID_RESPONSE);
      const payload: unknown = JSON.parse(text);
      if (!isRecord(payload) || !isRecord(payload.data) || !Array.isArray(payload.data.items)) return err(INVALID_RESPONSE);
      const items: QuizHistoryItem[] = [];
      for (const raw of payload.data.items) {
        if (!isRecord(raw)) return err(INVALID_RESPONSE);
        if (typeof raw.attemptId !== 'string' || typeof raw.quizId !== 'string' || typeof raw.quizTitle !== 'string') return err(INVALID_RESPONSE);
        if (typeof raw.courseId !== 'string' || typeof raw.courseTitle !== 'string' || typeof raw.lessonId !== 'string') return err(INVALID_RESPONSE);
        if (typeof raw.submittedAt !== 'string' || typeof raw.passed !== 'boolean') return err(INVALID_RESPONSE);
        if (typeof raw.percent !== 'number' || !Number.isInteger(raw.percent) || raw.percent < 0 || raw.percent > 100) return err(INVALID_RESPONSE);
        if (typeof raw.quizVersion !== 'number' || !Number.isInteger(raw.quizVersion) || raw.quizVersion < 1) return err(INVALID_RESPONSE);
        items.push({
          attemptId: raw.attemptId,
          quizId: raw.quizId,
          quizVersion: raw.quizVersion,
          quizTitle: raw.quizTitle,
          courseId: raw.courseId,
          courseTitle: raw.courseTitle,
          lessonId: raw.lessonId,
          percent: raw.percent,
          passed: raw.passed,
          submittedAt: raw.submittedAt,
        });
      }
      return ok(items);
    } catch {
      return err(NETWORK_ERROR);
    }
  }
}
