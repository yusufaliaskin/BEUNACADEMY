import type { LocalAuthorityDatabase } from './database';
import type { SqliteBindValue, SqliteExecutor } from '../sqlite/driver';
import {
  assertLocalId,
  assertProfileExists,
  personalValidationError,
} from './personalRepositorySupport';

export type LocalThemePreference = 'system' | 'light' | 'dark';

/** Single local preferences row per profile; field names mirror the shared `UserPreferences` contract. */
export interface LocalProfilePreferences {
  readonly profileId: string;
  readonly language: string;
  readonly themePreference: LocalThemePreference;
  readonly timezone: string;
  readonly dailyGoalMinutes: number;
  readonly notificationsEnabled: boolean;
  readonly remindersEnabled: boolean;
  readonly reminderTime: string | null;
  readonly notifyCourseUpdates: boolean;
  readonly notifyAchievements: boolean;
  readonly notifyMissions: boolean;
  readonly notifyWeeklySummary: boolean;
  readonly videoAutoplay: boolean;
  readonly wifiOnlyDownloads: boolean;
  readonly reduceMotion: boolean;
  readonly fontScale: number;
  readonly highContrast: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UpdateLocalProfilePreferencesInput {
  readonly language?: string;
  readonly themePreference?: LocalThemePreference;
  readonly timezone?: string;
  readonly dailyGoalMinutes?: number;
  readonly notificationsEnabled?: boolean;
  readonly remindersEnabled?: boolean;
  readonly reminderTime?: string | null;
  readonly notifyCourseUpdates?: boolean;
  readonly notifyAchievements?: boolean;
  readonly notifyMissions?: boolean;
  readonly notifyWeeklySummary?: boolean;
  readonly videoAutoplay?: boolean;
  readonly wifiOnlyDownloads?: boolean;
  readonly reduceMotion?: boolean;
  readonly fontScale?: number;
  readonly highContrast?: boolean;
}

export const DEFAULT_LOCAL_PROFILE_PREFERENCES = {
  language: 'tr',
  themePreference: 'system',
  timezone: 'Europe/Istanbul',
  dailyGoalMinutes: 15,
  notificationsEnabled: true,
  remindersEnabled: false,
  reminderTime: null,
  notifyCourseUpdates: true,
  notifyAchievements: true,
  notifyMissions: true,
  notifyWeeklySummary: true,
  videoAutoplay: false,
  wifiOnlyDownloads: false,
  reduceMotion: false,
  fontScale: 1,
  highContrast: false,
} as const satisfies Omit<LocalProfilePreferences, 'profileId' | 'createdAt' | 'updatedAt'>;

interface PreferenceRow extends Record<string, unknown> {
  profile_id: string;
  locale: string;
  theme: string;
  timezone: string;
  daily_goal_minutes: number;
  notifications_enabled: number;
  reminders_enabled: number;
  reminder_time: string | null;
  notify_course_updates: number;
  notify_achievements: number;
  notify_missions: number;
  notify_weekly_summary: number;
  video_autoplay: number;
  wifi_only_downloads: number;
  reduce_motion: number;
  font_scale: number;
  high_contrast: number;
  created_at: string;
  updated_at: string;
}

type PreferenceField = keyof UpdateLocalProfilePreferencesInput;

const FIELD_COLUMNS: Readonly<Record<PreferenceField, string>> = {
  language: 'locale',
  themePreference: 'theme',
  timezone: 'timezone',
  dailyGoalMinutes: 'daily_goal_minutes',
  notificationsEnabled: 'notifications_enabled',
  remindersEnabled: 'reminders_enabled',
  reminderTime: 'reminder_time',
  notifyCourseUpdates: 'notify_course_updates',
  notifyAchievements: 'notify_achievements',
  notifyMissions: 'notify_missions',
  notifyWeeklySummary: 'notify_weekly_summary',
  videoAutoplay: 'video_autoplay',
  wifiOnlyDownloads: 'wifi_only_downloads',
  reduceMotion: 'reduce_motion',
  fontScale: 'font_scale',
  highContrast: 'high_contrast',
};

const BOOLEAN_FIELDS: ReadonlySet<PreferenceField> = new Set([
  'notificationsEnabled',
  'remindersEnabled',
  'notifyCourseUpdates',
  'notifyAchievements',
  'notifyMissions',
  'notifyWeeklySummary',
  'videoAutoplay',
  'wifiOnlyDownloads',
  'reduceMotion',
  'highContrast',
]);

const REMINDER_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const LOCALE_PATTERN = /^[a-z]{2,3}(-[A-Za-z]{2,8})?$/;

function invalidField(field: string): Error {
  return personalValidationError(
    'preferences.fieldInvalid',
    `${field} tercihi geçersiz.`,
    'INVALID_PREFERENCE_VALUE',
  );
}

function mapPreferences(row: PreferenceRow): LocalProfilePreferences {
  return {
    profileId: row.profile_id,
    language: row.locale,
    themePreference: row.theme === 'light' || row.theme === 'dark' ? row.theme : 'system',
    timezone: row.timezone,
    dailyGoalMinutes: row.daily_goal_minutes,
    notificationsEnabled: row.notifications_enabled === 1,
    remindersEnabled: row.reminders_enabled === 1,
    reminderTime: row.reminder_time,
    notifyCourseUpdates: row.notify_course_updates === 1,
    notifyAchievements: row.notify_achievements === 1,
    notifyMissions: row.notify_missions === 1,
    notifyWeeklySummary: row.notify_weekly_summary === 1,
    videoAutoplay: row.video_autoplay === 1,
    wifiOnlyDownloads: row.wifi_only_downloads === 1,
    reduceMotion: row.reduce_motion === 1,
    fontScale: row.font_scale,
    highContrast: row.high_contrast === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Validates one patch entry and returns its bind value. */
function toBindValue(field: PreferenceField, value: unknown): SqliteBindValue {
  if (BOOLEAN_FIELDS.has(field)) {
    if (typeof value !== 'boolean') throw invalidField(field);
    return value ? 1 : 0;
  }
  switch (field) {
    case 'language':
      if (typeof value !== 'string' || !LOCALE_PATTERN.test(value)) throw invalidField(field);
      return value;
    case 'themePreference':
      if (value !== 'system' && value !== 'light' && value !== 'dark') throw invalidField(field);
      return value;
    case 'timezone': {
      if (typeof value !== 'string' || value.length > 64) throw invalidField(field);
      try {
        Intl.DateTimeFormat(undefined, { timeZone: value });
      } catch {
        throw invalidField(field);
      }
      return value;
    }
    case 'dailyGoalMinutes':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 5 || value > 480) {
        throw invalidField(field);
      }
      return value;
    case 'reminderTime':
      if (value === null) return null;
      if (typeof value !== 'string' || !REMINDER_TIME_PATTERN.test(value)) throw invalidField(field);
      return value;
    case 'fontScale':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.8 || value > 2) {
        throw invalidField(field);
      }
      return value;
    default:
      throw invalidField(field);
  }
}

async function ensureDefaultRow(tx: SqliteExecutor, profileId: string): Promise<string> {
  const now = new Date().toISOString();
  await tx.run(
    `INSERT OR IGNORE INTO local_profile_preferences (profile_id, created_at, updated_at)
     VALUES (?, ?, ?)`,
    [profileId, now, now],
  );
  return now;
}

async function readPreferences(tx: SqliteExecutor, profileId: string): Promise<LocalProfilePreferences> {
  const row = await tx.get<PreferenceRow>(
    'SELECT * FROM local_profile_preferences WHERE profile_id = ?',
    [profileId],
  );
  if (!row) throw new Error('Local profile preferences row is missing after ensure');
  return mapPreferences(row);
}

/**
 * Profile-scoped preferences with defaults. `get` lazily materializes the default
 * row (idempotent); `update` is a partial upsert that only touches provided fields.
 */
export class LocalProfilePreferencesRepository {
  constructor(private readonly authority: LocalAuthorityDatabase) {}

  async get(profileId: string): Promise<LocalProfilePreferences> {
    assertLocalId(profileId, 'Profil');
    return this.authority.transaction(async (tx) => {
      await assertProfileExists(tx, profileId);
      await ensureDefaultRow(tx, profileId);
      return readPreferences(tx, profileId);
    });
  }

  async update(profileId: string, patch: UpdateLocalProfilePreferencesInput): Promise<LocalProfilePreferences> {
    assertLocalId(profileId, 'Profil');
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw personalValidationError(
        'preferences.patchInvalid',
        'Tercih güncellemesi geçersiz.',
        'INVALID_PREFERENCES_PATCH',
      );
    }
    const entries: Array<{ column: string; value: SqliteBindValue }> = [];
    for (const [rawField, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      const field = rawField as PreferenceField;
      const column = FIELD_COLUMNS[field];
      if (!column) {
        throw personalValidationError(
          'preferences.unknownField',
          'Geçersiz tercih alanı.',
          'PREFERENCES_UNKNOWN_FIELD',
        );
      }
      entries.push({ column, value: toBindValue(field, value) });
    }
    return this.authority.transaction(async (tx) => {
      await assertProfileExists(tx, profileId);
      const now = await ensureDefaultRow(tx, profileId);
      if (entries.length > 0) {
        const assignments = entries.map((entry) => `${entry.column} = ?`).join(', ');
        await tx.run(
          `UPDATE local_profile_preferences SET ${assignments}, updated_at = ? WHERE profile_id = ?`,
          [...entries.map((entry) => entry.value), now, profileId],
        );
      }
      return readPreferences(tx, profileId);
    });
  }
}