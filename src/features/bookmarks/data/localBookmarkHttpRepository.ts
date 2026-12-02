import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { BookmarkItem, SetBookmarkInput } from '@/contracts/models';
import { SupabaseBookmarkRepository } from './supabaseBookmarkRepository';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface LocalBookmarkHttpRepositoryOptions {
  readonly baseUrl?: string;
  readonly fetcher?: FetchLike;
}

const INVALID_RESPONSE = new AppError({
  code: 'UNKNOWN',
  messageKey: 'bookmarks.localInvalidResponse',
  safeMessage: 'Kaydedilenler yanıtı okunamadı.',
});
const NETWORK_ERROR = new AppError({
  code: 'NETWORK',
  messageKey: 'bookmarks.localUnavailable',
  safeMessage: 'Kaydedilenler hizmetine şu anda ulaşılamıyor.',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapHttpError(status: number): AppError {
  if (status === 401) return new AppError({ code: 'AUTH_REQUIRED', messageKey: 'bookmarks.sessionRequired', safeMessage: 'Kaydedilenleri görmek için oturum açmanız gerekiyor.' });
  if (status === 403) return new AppError({ code: 'FORBIDDEN', messageKey: 'bookmarks.forbidden', safeMessage: 'Bu işlem için yetkiniz yok.' });
  if (status === 404) return new AppError({ code: 'NOT_FOUND', messageKey: 'bookmarks.notFound', safeMessage: 'Kurs bulunamadı.' });
  if (status === 409) return new AppError({ code: 'CONFLICT', messageKey: 'bookmarks.conflict', safeMessage: 'Kayıt başka bir işlemle değişti.' });
  if (status === 400) return new AppError({ code: 'VALIDATION', messageKey: 'bookmarks.invalidInput', safeMessage: 'Geçersiz kayıt isteği.' });
  return status >= 500 ? NETWORK_ERROR : INVALID_RESPONSE;
}

function parseBookmarkItem(value: unknown): BookmarkItem | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || value.id.length === 0) return null;
  if (typeof value.profileId !== 'string' || value.profileId.length === 0) return null;
  if (value.itemType !== 'course' && value.itemType !== 'lesson') return null;
  if (typeof value.itemId !== 'string' || value.itemId.length === 0) return null;
  if (typeof value.bookmarked !== 'boolean') return null;
  if (typeof value.revision !== 'number' || !Number.isInteger(value.revision) || value.revision < 0) return null;
  if (typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))) return null;
  return {
    id: value.id,
    profileId: value.profileId as BookmarkItem['profileId'],
    itemType: value.itemType,
    itemId: value.itemId,
    bookmarked: value.bookmarked,
    revision: value.revision,
    updatedAt: value.updatedAt as BookmarkItem['updatedAt'],
  };
}

/**
 * Local-authority bookmark adapter. Keeps the Supabase repository contract so the
 * existing bookmark hooks/screens do not need a parallel personal data path.
 */
export class LocalBookmarkHttpRepository extends SupabaseBookmarkRepository {
  private readonly basePath: string;
  private readonly fetcher: FetchLike;

  constructor(options: LocalBookmarkHttpRepositoryOptions = {}) {
    super();
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
    const baseUrl = options.baseUrl ?? '';
    if (baseUrl) {
      let parsed: URL;
      try { parsed = new URL(baseUrl); } catch { throw new Error('Local bookmark URL must be loopback.'); }
      if (parsed.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(parsed.hostname) || !parsed.port || parsed.username || parsed.password) {
        throw new Error('Local bookmark URL must be loopback.');
      }
      this.basePath = parsed.origin;
    } else {
      this.basePath = '';
    }
  }

  private async request(path: string, method: 'GET' | 'PUT', body?: Readonly<Record<string, unknown>>): Promise<Result<Record<string, unknown>>> {
    try {
      const response = await this.fetcher(`${this.basePath}${path}`, {
        method,
        headers: body
          ? { Accept: 'application/json', 'Content-Type': 'application/json' }
          : { Accept: 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
        credentials: 'same-origin',
        redirect: 'error',
      });
      if (!response.ok) return err(mapHttpError(response.status));
      const text = await response.text();
      if (text.length > 512_000) return err(INVALID_RESPONSE);
      const envelope: unknown = JSON.parse(text);
      return isRecord(envelope) && isRecord(envelope.data) ? ok(envelope.data) : err(INVALID_RESPONSE);
    } catch {
      return err(NETWORK_ERROR);
    }
  }

  override async listBookmarks(): Promise<Result<readonly BookmarkItem[]>> {
    const response = await this.request('/api/me/bookmarks', 'GET');
    if (!response.ok) return response;
    const items = response.data.items;
    if (!Array.isArray(items)) return err(INVALID_RESPONSE);
    const parsed = items.map(parseBookmarkItem);
    return parsed.some((item) => item === null) ? err(INVALID_RESPONSE) : ok(parsed as BookmarkItem[]);
  }

  override async setBookmark(input: SetBookmarkInput): Promise<Result<BookmarkItem>> {
    if (input.itemType !== 'course' || !input.itemId.trim()) {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'bookmarks.invalidInput',
        safeMessage: 'Geçersiz kayıt isteği.',
      }));
    }
    const response = await this.request(
      `/api/courses/${encodeURIComponent(input.itemId)}/bookmark`,
      'PUT',
      { bookmarked: input.desiredState },
    );
    if (!response.ok) return response;
    const item = parseBookmarkItem(response.data);
    return item ? ok(item) : err(INVALID_RESPONSE);
  }
}