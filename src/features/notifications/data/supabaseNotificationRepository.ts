import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  AppNotification,
  DeviceTokenRegistration,
  PaginatedResult,
} from '@/contracts/models';
import type { Database } from '@/data/supabase/database.types';
import { validateNotificationRoute } from '@/features/notifications/domain/routeAllowlist';
import {
  accountAbortedResult,
  AccountScopeManager,
  defaultAccountScopeManager,
} from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

export interface SupabaseNotificationRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly pushEnabled?: boolean;
}

interface LooseQuery extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns?: string): LooseQuery;
  eq(column: string, value: unknown): LooseQuery;
  in(column: string, values: readonly string[]): LooseQuery;
  order(column: string, options?: { ascending?: boolean }): LooseQuery;
  range(from: number, to: number): PromiseLike<{ data: unknown; error: unknown }>;
  insert(rows: Record<string, unknown> | Record<string, unknown>[]): LooseQuery;
  upsert(rows: Record<string, unknown> | Record<string, unknown>[], options?: { onConflict?: string; ignoreDuplicates?: boolean }): PromiseLike<{ data: unknown; error: unknown }>;
}

function loose(client: SupabaseClient<Database>) {
  return (client as unknown as { from(table: string): LooseQuery }).from.bind(client);
}

function rpc(client: SupabaseClient<Database>) {
  return (
    name: string,
    args?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }> =>
    (
      client as unknown as {
        rpc(n: string, a?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
      }
    ).rpc(name, args);
}

type NotificationRow = {
  id: string;
  audience: string;
  user_id: string | null;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  created_at: string;
};

function mapNotificationRow(row: NotificationRow, readIds: ReadonlySet<string>): AppNotification {
  const safeRoute = validateNotificationRoute(row.href);
  return {
    id: row.id,
    profileId: row.user_id ?? '',
    title: row.title,
    body: row.body ?? null,
    kind: row.type,
    screenRoute: safeRoute.ok ? safeRoute.data : null,
    read: readIds.has(row.id),
    createdAt: row.created_at,
    readAt: null,
  };
}

/**
 * Notifications over the hosted schema. Visibility is decided by RLS
 * (audience = 'all' or the authenticated user); read state lives in notification_reads.
 */
export class SupabaseNotificationRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
  private readonly pushEnabled: boolean;

  constructor(options: SupabaseNotificationRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    this.pushEnabled = options.pushEnabled ?? false;
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    return this.injectedClient ? ok(this.injectedClient) : getSupabaseClient();
  }

  private async requireUserId(client: SupabaseClient<Database>): Promise<Result<string>> {
    const { data } = await client.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Bildirimler için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    return ok(userId);
  }

  async listNotifications(input?: {
    readonly cursor?: string | null;
    readonly limit?: number;
  }): Promise<Result<PaginatedResult<AppNotification>>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    const limit = Math.min(50, Math.max(1, Math.trunc(input?.limit ?? 20)));
    const offset = input?.cursor ? Math.max(0, Number.parseInt(input.cursor, 10) || 0) : 0;

    try {
      const { data, error } = await loose(client)('notifications')
        .select('id, audience, user_id, type, title, body, href, created_at')
        .order('created_at', { ascending: false })
        .range(offset, offset + limit);

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      const rows = (Array.isArray(data) ? data : []) as NotificationRow[];
      const hasMore = rows.length > limit;
      const rawVisible = rows.slice(0, limit);

      const prefsRes = await loose(client)('user_settings')
        .select('notify_course_updates,notify_announcements')
        .eq('profile_id', uidRes.data);
      const prefRow = Array.isArray(prefsRes.data)
        ? (prefsRes.data[0] as { notify_course_updates?: boolean; notify_announcements?: boolean } | undefined)
        : undefined;
      const courseUpdates = prefRow?.notify_course_updates ?? true;
      const announcements = prefRow?.notify_announcements ?? true;
      const visible = rawVisible.filter((row) =>
        row.type === 'course' ? courseUpdates : row.type === 'system' ? announcements : true,
      );

      const readIds = new Set<string>();
      if (visible.length > 0) {
        const { data: readRows, error: readError } = await loose(client)('notification_reads')
          .select('notification_id')
          .eq('profile_id', uidRes.data)
          .in('notification_id', visible.map((row) => row.id));
        if (readError) {
          logSafeError(mapSupabaseError(readError));
        } else if (Array.isArray(readRows)) {
          for (const row of readRows as { notification_id: string }[]) readIds.add(row.notification_id);
        }
      }

      return ok({
        items: visible.map((row) => mapNotificationRow(row, readIds)),
        nextCursor: hasMore ? String(offset + limit) : null,
        hasMore,
      });
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async markNotificationRead(notificationId: string): Promise<Result<void>> {
    return this.upsertReads([notificationId]);
  }

  async markAllNotificationsRead(): Promise<Result<void>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      const { data, error } = await loose(client)('notifications').select('id').range(0, 499);
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }
      const ids = (Array.isArray(data) ? data as { id: string }[] : []).map((row) => row.id);
      return this.upsertReads(ids);
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  private async upsertReads(notificationIds: readonly string[]): Promise<Result<void>> {
    if (notificationIds.length === 0) return ok(undefined);
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      const rows = notificationIds.map((notificationId) => ({
        profile_id: uidRes.data,
        notification_id: notificationId,
      }));
      const { error } = await loose(client)('notification_reads').upsert(rows, {
        onConflict: 'profile_id,notification_id',
        ignoreDuplicates: true,
      });
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(undefined);
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async registerDeviceToken(registration: DeviceTokenRegistration): Promise<Result<void>> {
    if (!this.pushEnabled) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'notifications.pushDisabled',
          safeMessage: 'Anlık bildirim sağlayıcısı bu ortamda etkin değil.',
          causeCode: 'PUSH_FEATURE_GATED',
        }),
      );
    }

    if (!registration.token.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'notifications.invalidToken',
          safeMessage: 'Geçersiz cihaz bildirim anahtarı.',
          causeCode: 'INVALID_PUSH_TOKEN',
        }),
      );
    }

    if (!registration.installationId) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'notifications.invalidToken',
          safeMessage: 'Cihaz kimliği eksik olduğu için bildirim kaydı yapılamadı.',
          causeCode: 'MISSING_INSTALLATION_ID',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;

    try {
      const { error } = await rpc(clientRes.data)('register_push_device', {
        p_token: registration.token,
        p_installation_id: registration.installationId,
        p_platform: registration.platform,
        p_provider: registration.provider ?? 'expo',
        p_app_version: registration.appVersion ?? null,
      });
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(undefined);
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async unregisterDeviceToken(installationId: string): Promise<Result<void>> {
    if (!installationId.trim()) return ok(undefined);
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    try {
      const { error } = await rpc(clientRes.data)('revoke_push_device', {
        p_installation_id: installationId,
      });
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(undefined);
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
