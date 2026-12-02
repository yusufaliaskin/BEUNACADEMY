import { AppError, err, ok, type Result } from '@/contracts/errors';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export const CONTENT_REPORT_CATEGORIES = [
  'wrong_info',
  'typo',
  'video',
  'code',
  'quiz',
  'media',
  'other',
] as const;

export type ContentReportCategory = (typeof CONTENT_REPORT_CATEGORIES)[number];

export interface ContentReportInput {
  readonly category: ContentReportCategory;
  readonly message: string;
  readonly courseId?: string;
  readonly lessonId?: string;
  readonly quizId?: string;
  readonly blockId?: string;
}

const NETWORK_ERROR = new AppError({
  code: 'NETWORK',
  messageKey: 'contentReport.unavailable',
  safeMessage: 'İçerik bildirimi şu anda gönderilemiyor.',
});

/** Learner-facing content error reports over the local authority. */
export class LocalContentReportHttpRepository {
  private readonly fetcher: FetchLike;

  constructor(options: { readonly fetcher?: FetchLike } = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
  }

  async submit(input: ContentReportInput): Promise<Result<{ readonly id: string }>> {
    if (!CONTENT_REPORT_CATEGORIES.includes(input.category)) {
      return err(new AppError({ code: 'VALIDATION', messageKey: 'contentReport.category', safeMessage: 'Bildirim türü geçersiz.', retryable: false }));
    }
    const message = input.message.trim();
    if (message.length < 5 || message.length > 2000) {
      return err(new AppError({ code: 'VALIDATION', messageKey: 'contentReport.message', safeMessage: 'Bildirim metni 5 ile 2000 karakter arasında olmalı.', retryable: false }));
    }
    try {
      const response = await this.fetcher('/api/content-reports', {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'error',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: input.category,
          message,
          ...(input.courseId ? { courseId: input.courseId } : {}),
          ...(input.lessonId ? { lessonId: input.lessonId } : {}),
          ...(input.quizId ? { quizId: input.quizId } : {}),
          ...(input.blockId ? { blockId: input.blockId } : {}),
        }),
      });
      if (!response.ok) {
        if (response.status === 401) {
          return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'contentReport.sessionRequired', safeMessage: 'Bildirim için giriş yapmanız gerekiyor.' }));
        }
        if (response.status === 429) {
          return err(new AppError({ code: 'RATE_LIMIT', messageKey: 'contentReport.rateLimited', safeMessage: 'Çok fazla bildirim gönderdiniz. Lütfen sonra tekrar deneyin.' }));
        }
        if (response.status === 400) {
          return err(new AppError({ code: 'VALIDATION', messageKey: 'contentReport.invalid', safeMessage: 'Bildirim bilgileri geçersiz.' }));
        }
        return err(NETWORK_ERROR);
      }
      const text = await response.text();
      const payload: unknown = JSON.parse(text);
      const data = typeof payload === 'object' && payload !== null && 'data' in payload
        ? (payload as { data: unknown }).data
        : null;
      const id = typeof data === 'object' && data !== null && 'id' in data
        ? (data as { id: unknown }).id
        : null;
      return typeof id === 'string' ? ok({ id }) : err(NETWORK_ERROR);
    } catch {
      return err(NETWORK_ERROR);
    }
  }
}
