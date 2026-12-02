import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { AppNotification, PaginatedResult } from '@/contracts/models';
import { validateNotificationRoute } from '@/features/notifications/domain/routeAllowlist';
import { SupabaseNotificationRepository } from './supabaseNotificationRepository';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface LocalNotificationHttpRepositoryOptions {
  readonly baseUrl?: string;
  readonly fetcher?: FetchLike;
}

const INVALID_RESPONSE = new AppError({
  code: 'UNKNOWN',
  messageKey: 'notifications.localInvalidResponse',
  safeMessage: 'Bildirim yanıtı okunamadı.',
});
const NETWORK_ERROR = new AppError({
  code: 'NETWORK',
  messageKey: 'notifications.localUnavailable',
  safeMessage: 'Bildirim hizmetine şu anda ulaşılamıyor.',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapHttpError(status: number): AppError {
  if (status === 401) return new AppError({ code: 'AUTH_REQUIRED', messageKey: 'notifications.sessionRequired', safeMessage: 'Bildirimleri görmek için oturum açmanız gerekiyor.' });
  if (status === 403) return new AppError({ code: 'FORBIDDEN', messageKey: 'notifications.forbidden', safeMessage: 'Bu işlem için yetkiniz yok.' });
  if (status === 404) return new AppError({ code: 'NOT_FOUND', messageKey: 'notifications.notFound', safeMessage: 'Bildirim bulunamadı.' });
  if (status === 400) return new AppError({ code: 'VALIDATION', messageKey: 'notifications.invalidInput', safeMessage: 'Geçersiz bildirim isteği.' });
  return status >= 500 ? NETWORK_ERROR : INVALID_RESPONSE;
}

function parseNotification(value: unknown): AppNotification | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || !value.id) return null;
  if (typeof value.profileId !== 'string' || !value.profileId) return null;
  if (typeof value.kind !== 'string' || !value.kind) return null;
  if (typeof value.title !== 'string' || !value.title) return null;
  if (!(value.body === null || typeof value.body === 'string')) return null;
  if (!(value.screenRoute === null || typeof value.screenRoute === 'string')) return null;
  if (typeof value.read !== 'boolean') return null;
  if (typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt))) return null;
  if (!(value.readAt === null || (typeof value.readAt === 'string' && Number.isFinite(Date.parse(value.readAt))))) return null;
  const safeRoute = validateNotificationRoute(value.screenRoute);
  if (!safeRoute.ok) return null;
  return {
    id: value.id,
    profileId: value.profileId as AppNotification['profileId'],
    title: value.title,
    body: value.body,
    kind: value.kind,
    screenRoute: safeRoute.data,
    read: value.read,
    createdAt: value.createdAt as AppNotification['createdAt'],
    readAt: value.readAt as AppNotification['readAt'],
  };
}

/**
 * Local-authority notification inbox adapter. Keeps the Supabase repository contract
 * so notification hooks/screens work unchanged; push token methods stay feature-gated
 * on the Supabase base class and are never selected in local mode.
 */
export class LocalNotificationHttpRepository extends SupabaseNotificationRepository {
  private readonly basePath: string;
  private readonly fetcher: FetchLike;

  constructor(options: LocalNotificationHttpRepositoryOptions = {}) {
    super({ pushEnabled: false });
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
    const baseUrl = options.baseUrl ?? '';
    if (baseUrl) {
      let parsed: URL;
      try { parsed = new URL(baseUrl); } catch { throw new Error('Local notification URL must be loopback.'); }
      if (parsed.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(parsed.hostname) || !parsed.port || parsed.username || parsed.password) {
        throw new Error('Local notification URL must be loopback.');
      }
      this.basePath = parsed.origin;
    } else {
      this.basePath = '';
    }
  }

  private async request(path: string, method: 'GET' | 'PUT'): Promise<Result<Record<string, unknown>>> {
    try {
      const response = await this.fetcher(`${this.basePath}${path}`, {
        method,
        headers: { Accept: 'application/json' },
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

  override async listNotifications(_input?: {
    readonly cursor?: string | null;
    readonly limit?: number;
  }): Promise<Result<PaginatedResult<AppNotification>>> {
    const response = await this.request('/api/me/notifications', 'GET');
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const parsed = response.data.items.map(parseNotification);
    if (parsed.some((item) => item === null)) return err(INVALID_RESPONSE);
    return ok({
      items: parsed as AppNotification[],
      nextCursor: typeof response.data.nextCursor === 'string' ? response.data.nextCursor : null,
      hasMore: response.data.hasMore === true,
    });
  }

  override async markNotificationRead(notificationId: string): Promise<Result<void>> {
    if (!/^[A-Za-z0-9._:-]{1,150}$/.test(notificationId)) {
      return err(new AppError({ code: 'VALIDATION', messageKey: 'notifications.invalidInput', safeMessage: 'Geçersiz bildirim isteği.' }));
    }
    const response = await this.request(`/api/me/notifications/${encodeURIComponent(notificationId)}/read`, 'PUT');
    return response.ok ? ok(undefined) : response;
  }

  override async markAllNotificationsRead(): Promise<Result<void>> {
    const response = await this.request('/api/me/notifications/read-all', 'PUT');
    return response.ok ? ok(undefined) : response;
  }
}
