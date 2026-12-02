import type { LocalAuthorityDatabase } from './database';
import {
  assertLimit,
  assertLocalId,
  assertProfileExists,
  personalValidationError,
} from './personalRepositorySupport';

export const NOTIFICATION_DEFAULT_LIMIT = 50;
export const NOTIFICATION_MAX_LIMIT = 200;

/** Local notification DTO aligned with the shared `AppNotification` contract. */
export interface LocalNotification {
  readonly id: string;
  readonly profileId: string;
  readonly kind: string;
  readonly title: string;
  readonly body: string | null;
  readonly screenRoute: string | null;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface CreateLocalNotificationInput {
  /** Caller-generated unique id (e.g. `crypto.randomUUID()`); only real events may create rows. */
  readonly id: string;
  readonly profileId: string;
  readonly kind: string;
  readonly title: string;
  readonly body?: string | null;
  readonly screenRoute?: string | null;
}

interface NotificationRow extends Record<string, unknown> {
  id: string;
  profile_id: string;
  kind: string;
  title: string;
  body: string | null;
  screen_route: string | null;
  read_at: string | null;
  created_at: string;
}

function mapNotification(row: NotificationRow): LocalNotification {
  return {
    id: row.id,
    profileId: row.profile_id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    screenRoute: row.screen_route,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

function normalizeText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw personalValidationError(
      'notifications.fieldInvalid',
      `${field} alanı geçersiz.`,
      'INVALID_NOTIFICATION_FIELD',
    );
  }
  return value;
}

function normalizeRoute(route: unknown): string | null {
  if (route === undefined || route === null) return null;
  if (typeof route !== 'string' || route.length > 200) {
    throw personalValidationError(
      'notifications.routeInvalid',
      'Bildirim yönlendirmesi geçersiz.',
      'INVALID_NOTIFICATION_ROUTE',
    );
  }
  const trimmed = route.trim();
  if (!trimmed) return null;
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    throw personalValidationError(
      'notifications.routeInvalid',
      'Bildirim yönlendirmesi geçersiz.',
      'INVALID_NOTIFICATION_ROUTE',
    );
  }
  return trimmed;
}

const NOTIFICATION_SELECT = `
  SELECT id, profile_id, kind, title, body, screen_route, read_at, created_at
  FROM local_notifications
`;

/**
 * Profile-isolated notification inbox. Rows are only created for real events by
 * trusted backend callers; every read/write path filters by `profile_id`.
 */
export class LocalNotificationsRepository {
  constructor(private readonly authority: LocalAuthorityDatabase) {}

  async create(input: CreateLocalNotificationInput): Promise<LocalNotification> {
    const id = assertLocalId(input?.id, 'Bildirim');
    const profileId = assertLocalId(input?.profileId, 'Profil');
    const kind = normalizeText(input?.kind, 'Bildirim tipi', 40);
    const title = normalizeText(input?.title, 'Bildirim başlığı', 200);
    const body = input?.body === undefined || input.body === null
      ? null
      : normalizeText(input.body, 'Bildirim gövdesi', 2000);
    const screenRoute = normalizeRoute(input?.screenRoute);
    return this.authority.transaction(async (tx) => {
      await assertProfileExists(tx, profileId);
      const createdAt = new Date().toISOString();
      await tx.run(
        `INSERT INTO local_notifications
           (id, profile_id, kind, title, body, screen_route, read_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
        [id, profileId, kind, title, body, screenRoute, createdAt],
      );
      const saved = await tx.get<NotificationRow>(`${NOTIFICATION_SELECT} WHERE id = ?`, [id]);
      if (!saved) throw new Error('Local notification write was not persisted');
      return mapNotification(saved);
    });
  }

  /** Newest first (`created_at DESC`, id tiebreak) for the current profile only. */
  async list(
    profileId: string,
    options: { readonly limit?: number } = {},
  ): Promise<readonly LocalNotification[]> {
    assertLocalId(profileId, 'Profil');
    const limit = assertLimit(options.limit, NOTIFICATION_DEFAULT_LIMIT, NOTIFICATION_MAX_LIMIT);
    return this.authority.read(async (db) => {
      const rows = await db.all<NotificationRow>(
        `${NOTIFICATION_SELECT} WHERE profile_id = ?
         ORDER BY created_at DESC, id DESC LIMIT ?`,
        [profileId, limit],
      );
      return rows.map(mapNotification);
    });
  }

  async unreadCount(profileId: string): Promise<number> {
    assertLocalId(profileId, 'Profil');
    return this.authority.read(async (db) => {
      const row = await db.get<{ count: number }>(
        'SELECT COUNT(*) AS count FROM local_notifications WHERE profile_id = ? AND read_at IS NULL',
        [profileId],
      );
      return row?.count ?? 0;
    });
  }

  /** Returns false when the id does not exist for this profile (isolation, no info leak). */
  async markRead(profileId: string, notificationId: string): Promise<boolean> {
    assertLocalId(profileId, 'Profil');
    assertLocalId(notificationId, 'Bildirim');
    return this.authority.transaction(async (tx) => {
      await assertProfileExists(tx, profileId);
      const updated = await tx.run(
        `UPDATE local_notifications SET read_at = COALESCE(read_at, ?)
         WHERE profile_id = ? AND id = ?`,
        [new Date().toISOString(), profileId, notificationId],
      );
      return updated.changes > 0;
    });
  }

  /** Marks every unread notification of this profile; returns the changed row count. */
  async markAllRead(profileId: string): Promise<number> {
    assertLocalId(profileId, 'Profil');
    return this.authority.transaction(async (tx) => {
      await assertProfileExists(tx, profileId);
      const updated = await tx.run(
        'UPDATE local_notifications SET read_at = ? WHERE profile_id = ? AND read_at IS NULL',
        [new Date().toISOString(), profileId],
      );
      return updated.changes;
    });
  }
}