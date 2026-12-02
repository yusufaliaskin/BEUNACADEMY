import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  AppNotification,
  DeviceTokenRegistration,
  PaginatedResult,
} from '@/contracts/models';
import type { Database, Tables } from '@/data/supabase/database.types';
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

function mapNotificationRow(row: Tables<'notifications'>): AppNotification {
  const safeRoute = validateNotificationRoute(row.screen_route);
  return {
    id: row.id,
    profileId: row.profile_id,
    title: row.title,
    body: row.body ?? null,
    kind: row.kind,
    screenRoute: safeRoute.ok ? safeRoute.data : null,
    read: row.read,
    createdAt: row.created_at,
    readAt: row.read_at ?? null,
  };
}

/**
 * Notifications & device push token repository with safe route validation
 * and explicit push feature-gating when cloud push is not configured/permitted.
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
      const { data, error } = await client
        .from('notifications')
        .select('*')
        .eq('profile_id', uidRes.data)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit);

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      const rows = data ?? [];
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit).map(mapNotificationRow);

      return ok({
        items,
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
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      const { error } = await client
        .from('notifications')
        .update({ read: true, read_at: new Date().toISOString() })
        .eq('id', notificationId)
        .eq('profile_id', uidRes.data);

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(undefined);
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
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
      const { error } = await client
        .from('notifications')
        .update({ read: true, read_at: new Date().toISOString() })
        .eq('profile_id', uidRes.data)
        .eq('read', false);

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(undefined);
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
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

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      const { error } = await client.from('user_devices').upsert(
        {
          profile_id: uidRes.data,
          push_token: registration.token,
          platform: registration.platform,
          active: true,
          last_seen_at: new Date().toISOString(),
        },
        { onConflict: 'profile_id,push_token' },
      );

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(undefined);
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async unregisterDeviceToken(token: string): Promise<Result<void>> {
    if (!token.trim()) return ok(undefined);

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      const { error } = await client
        .from('user_devices')
        .update({ active: false })
        .eq('profile_id', uidRes.data)
        .eq('push_token', token);

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(undefined);
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
