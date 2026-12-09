import type { QueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { DeleteAccountInput, UpdatePreferencesInput, UpdateProfileInput, UserPreferences, UserProfile } from '@/contracts/models';
import type { Database } from '@/data/supabase/database.types';
import { sanitizePreferencesUpdate, sanitizeProfileUpdate, validateAvatarStoragePath } from '@/features/profile/domain/profileValidation';
import { sniffImageMime } from './imageContent';
import { accountAbortedResult, AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { createPrivacyRequest } from '@/features/privacy/data/privacyRepository';
import { mapSupabaseError } from '@/services/supabase/errorMapper';
import { normalizeRole } from '@/features/auth/domain/accountValidation';

export interface SupabaseProfileRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly queryClient?: QueryClient;
}

type ProfileRow = {
  id: string; display_name: string | null; username: string | null; avatar_url: string | null;
  bio: string | null; role: 'user' | 'instructor' | 'creator' | 'moderator' | 'admin'; onboarding_completed: boolean; revision: number;
  created_at: string; updated_at: string;
  first_name?: string | null; last_name?: string | null;
  instructor_title?: string | null; expertise?: string | null;
  account_status?: UserProfile['accountStatus'];
};
type SettingsRow = {
  profile_id: string; theme_preference: 'light' | 'dark' | 'system'; language: 'tr' | 'en';
  timezone: string; daily_goal_minutes: number; weekly_goal_minutes: number;
  notify_course_updates: boolean; notify_reminders: boolean; notify_announcements: boolean; notify_new_courses: boolean;
  reduce_motion: boolean; high_contrast: boolean; reminder_time: string | null; reminder_days: string;
  auto_next_lesson: boolean; default_video_speed: number; reading_theme: 'system' | 'light' | 'dark' | 'sepia';
  reduce_transparency: boolean; haptics_enabled: boolean; liquid_glass_mode: 'full' | 'reduced' | 'flat';
  font_scale: number; revision: number; updated_at: string;
};
type Relation<Row, Write> = { Row: Row; Update: Partial<Write> & { revision: number }; Insert: never; Relationships: [] };
type ProfileFields = Omit<ProfileRow, 'id' | 'role' | 'account_status' | 'revision' | 'created_at' | 'updated_at'>;
type SettingsFields = Omit<SettingsRow, 'profile_id' | 'revision' | 'updated_at'>;
type SharedIdentityDatabase = { public: {
  Tables: { profiles: Relation<ProfileRow, ProfileFields>; user_settings: Relation<SettingsRow, SettingsFields> };
  Views: Record<never, never>; Functions: Record<never, never>;
} };
type IdentityClient = SupabaseClient<SharedIdentityDatabase>;

const PROFILE_COLUMNS =
  'id,display_name,username,avatar_url,bio,role,onboarding_completed,revision,created_at,updated_at,first_name,last_name,instructor_title,expertise,account_status';
const LEGACY_PROFILE_COLUMNS =
  'id,display_name,username,avatar_url,bio,role,onboarding_completed,revision,created_at,updated_at';

function isMissingColumn(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === '42703' || /column .* does not exist/i.test(String((error as { message?: string } | null)?.message ?? ''));
}
const SETTINGS_COLUMNS = 'profile_id,theme_preference,language,timezone,daily_goal_minutes,weekly_goal_minutes,notify_course_updates,notify_reminders,notify_announcements,notify_new_courses,reduce_motion,high_contrast,reminder_time,reminder_days,auto_next_lesson,default_video_speed,reading_theme,reduce_transparency,haptics_enabled,liquid_glass_mode,font_scale,revision,updated_at';

function mapProfile(row: ProfileRow): UserProfile {
  return {
    id: row.id, displayName: row.display_name, username: row.username, avatarId: null,
    firstName: row.first_name === undefined ? undefined : row.first_name,
    lastName: row.last_name === undefined ? undefined : row.last_name,
    instructorTitle: row.instructor_title === undefined ? undefined : row.instructor_title,
    expertise: row.expertise === undefined ? undefined : row.expertise,
    avatarUrl: row.avatar_url, bio: row.bio, role: normalizeRole(row.role),
    ...(row.account_status ? { accountStatus: row.account_status } : {}),
    onboardingCompleted: row.onboarding_completed, onboardingStep: 0,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function mapSettings(row: SettingsRow): UserPreferences {
  return {
    profileId: row.profile_id, themePreference: row.theme_preference, language: row.language,
    timezone: row.timezone, dailyGoalMinutes: row.daily_goal_minutes,
    weeklyGoalMinutes: row.weekly_goal_minutes, level: null, interests: [],
    reminderTime: row.reminder_time, reminderDays: row.reminder_days, remindersEnabled: row.notify_reminders,
    notifyCourseUpdates: row.notify_course_updates,
    notifyAnnouncements: row.notify_announcements,
    notifyNewCourses: row.notify_new_courses,
    notifyAchievements: false, notifyMissions: false,
    notifyWeeklySummary: false, reduceMotion: row.reduce_motion, fontScale: row.font_scale,
    highContrast: row.high_contrast,
    autoNextLesson: row.auto_next_lesson, defaultVideoSpeed: Number(row.default_video_speed),
    readingTheme: row.reading_theme, reduceTransparency: row.reduce_transparency,
    hapticsEnabled: row.haptics_enabled, liquidGlassMode: row.liquid_glass_mode,
    updatedAt: row.updated_at,
  };
}

const sessionRequired = () => new AppError({
  code: 'AUTH_REQUIRED', messageKey: 'error.authRequired', safeMessage: 'Bu işlem için oturum açmanız gerekiyor.',
});
const unsupportedFields = () => new AppError({
  code: 'VALIDATION', messageKey: 'profile.unsupportedFields', safeMessage: 'Bu alan ortak hesap ayarlarında desteklenmiyor.',
});
const conflict = () => new AppError({
  code: 'CONFLICT', messageKey: 'profile.revisionConflict', safeMessage: 'Bilgiler başka bir işlemle güncellendi. Yenileyip tekrar deneyin.',
  causeCode: 'REVISION_CONFLICT',
});

const sharedPreferencesMemo = new Map<string, { readonly at: number; readonly value: UserPreferences }>();

export class SupabaseProfileRepository {
  private readonly accountScope: AccountScopeManager;

  constructor(private readonly options: SupabaseProfileRepositoryOptions = {}) {
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
  }

  private async forAccount<T>(
    expectedId: string | null | undefined,
    action: (client: IdentityClient, id: string, signal: AbortSignal) => Promise<T>,
  ): Promise<Result<T>> {
    const resolved = this.options.client ? ok(this.options.client) : getSupabaseClient();
    if (!resolved.ok) return resolved;
    const client = resolved.data as unknown as IdentityClient;
    const { epoch, signal } = this.accountScope.captureRequestContext();
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      const id = data.session?.user.id;
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (!id) return err(sessionRequired());
      const scopedId = this.accountScope.getAccountId();
      if ((expectedId !== undefined && expectedId !== id) || (scopedId !== null && scopedId !== id)) {
        return accountAbortedResult();
      }
      const result = await action(client, id, signal);
      return this.accountScope.isStale(epoch, signal) ? accountAbortedResult() : ok(result);
    } catch (error) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      return err(error instanceof AppError ? error : mapSupabaseError(error));
    }
  }

  private async readProfile(client: IdentityClient, id: string, signal: AbortSignal): Promise<ProfileRow> {
    for (const columns of [PROFILE_COLUMNS, LEGACY_PROFILE_COLUMNS]) {
      const { data, error } = await client.from('profiles').select(columns as never).eq('id', id).abortSignal(signal).single();
      if (!error) return data as unknown as ProfileRow;
      if (!isMissingColumn(error)) throw error;
    }
    throw new Error('profile_columns_unavailable');
  }

  private async readSettings(client: IdentityClient, id: string, signal: AbortSignal): Promise<SettingsRow> {
    const { data, error } = await client.from('user_settings').select(SETTINGS_COLUMNS).eq('profile_id', id).abortSignal(signal).single();
    if (error) throw error;
    return data;
  }

  getProfile(expectedId?: string | null): Promise<Result<UserProfile>> {
    return this.forAccount(expectedId, async (client, id, signal) => mapProfile(await this.readProfile(client, id, signal)));
  }

  async updateProfile(input: UpdateProfileInput, expectedId?: string | null): Promise<Result<UserProfile>> {
    const result = sanitizeProfileUpdate({ ...input });
    if (!result.ok) return result;
    const { firstName, lastName, displayName, username, avatarUrl, bio, onboardingCompleted, avatarId, onboardingStep } = result.data;
    if (avatarId !== undefined || onboardingStep !== undefined) return err(unsupportedFields());
    const fields: Record<string, unknown> = {
      display_name: displayName, username, avatar_url: avatarUrl, bio, onboarding_completed: onboardingCompleted,
    };
    if (firstName !== undefined || lastName !== undefined) {
      fields.first_name = firstName ?? null;
      fields.last_name = lastName ?? null;
    }
    const selectColumns = firstName !== undefined || lastName !== undefined ? PROFILE_COLUMNS : LEGACY_PROFILE_COLUMNS;
    return this.forAccount(expectedId, async (client, id, signal) => {
      const current = await this.readProfile(client, id, signal);
      if (Object.values(fields).every((value) => value === undefined)) return mapProfile(current);
      const { data, error } = await client.from('profiles').update({ ...fields, revision: current.revision + 1 } as never)
        .eq('id', id).eq('revision', current.revision).select(selectColumns as never).abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!data) throw conflict();
      return mapProfile(data as unknown as ProfileRow);
    });
  }

  getPreferences(expectedId?: string | null): Promise<Result<UserPreferences>> {
    return this.forAccount(expectedId, async (client, id, signal) => {
      const memo = sharedPreferencesMemo.get(id);
      if (memo && Date.now() - memo.at < 10_000) return memo.value;
      const value = mapSettings(await this.readSettings(client, id, signal));
      sharedPreferencesMemo.set(id, { at: Date.now(), value });
      return value;
    });
  }

  async updatePreferences(input: UpdatePreferencesInput, expectedId?: string | null): Promise<Result<UserPreferences>> {
    const result = sanitizePreferencesUpdate({ ...input });
    if (!result.ok) return result;
    const { themePreference, language, timezone, dailyGoalMinutes, weeklyGoalMinutes, remindersEnabled,
      notifyCourseUpdates, notifyAnnouncements, notifyNewCourses, reduceMotion, highContrast, reminderTime, reminderDays,
      autoNextLesson, defaultVideoSpeed, readingTheme, reduceTransparency, hapticsEnabled,
      liquidGlassMode, fontScale, ...unsupported } = result.data;
    if (Object.values(unsupported).some((value) => value !== undefined)) return err(unsupportedFields());
    if (language !== undefined && language !== 'tr' && language !== 'en') return err(unsupportedFields());
    const fields: Partial<SettingsFields> = {
      theme_preference: themePreference, language, timezone, daily_goal_minutes: dailyGoalMinutes,
      notify_reminders: remindersEnabled, notify_course_updates: notifyCourseUpdates,
      notify_announcements: notifyAnnouncements, notify_new_courses: notifyNewCourses,
      reduce_motion: reduceMotion, high_contrast: highContrast,
      weekly_goal_minutes: weeklyGoalMinutes, reminder_time: reminderTime, reminder_days: reminderDays,
      auto_next_lesson: autoNextLesson, default_video_speed: defaultVideoSpeed,
      reading_theme: readingTheme, reduce_transparency: reduceTransparency,
      haptics_enabled: hapticsEnabled, liquid_glass_mode: liquidGlassMode, font_scale: fontScale,
    };
    return this.forAccount(expectedId, async (client, id, signal) => {
      const current = await this.readSettings(client, id, signal);
      if (Object.values(fields).every((value) => value === undefined)) return mapSettings(current);
      const { data, error } = await client.from('user_settings').update({ ...fields, revision: current.revision + 1 })
        .eq('profile_id', id).eq('revision', current.revision).select(SETTINGS_COLUMNS).abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!data) throw conflict();
      sharedPreferencesMemo.delete(id);
      return mapSettings(data);
    });
  }

  getSignedAvatarUrl(storagePath: string, _expiresInSeconds = 300): Promise<Result<string>> {
    return this.forAccount(undefined, async (client, id) => {
      const validated = validateAvatarStoragePath(id, storagePath);
      if (!validated.ok) throw validated.error;
      const { data } = client.storage.from('avatars').getPublicUrl(validated.data);
      return data.publicUrl;
    });
  }

  async uploadAvatar(
    input: { readonly uri: string; readonly mimeType: string },
    expectedId?: string | null,
  ): Promise<Result<UserProfile>> {
    return this.forAccount(expectedId, async (client, id, signal) => {
      const response = await fetch(input.uri);
      if (!response.ok) {
        throw new AppError({
          code: 'VALIDATION',
          messageKey: 'profile.avatarReadFailed',
          safeMessage: 'Seçilen fotoğraf okunamadı.',
          causeCode: 'AVATAR_READ_FAILED',
        });
      }
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength === 0) {
        throw new AppError({
          code: 'VALIDATION',
          messageKey: 'profile.avatarEmpty',
          safeMessage: 'Seçilen fotoğraf boş.',
          causeCode: 'AVATAR_EMPTY',
        });
      }
      if (buffer.byteLength > 2 * 1024 * 1024) {
        throw new AppError({
          code: 'VALIDATION',
          messageKey: 'profile.avatarTooLarge',
          safeMessage: 'Profil fotoğrafı en fazla 2 MB olabilir.',
          causeCode: 'AVATAR_TOO_LARGE',
        });
      }
      const sniffedMime = sniffImageMime(new Uint8Array(buffer));
      if (!sniffedMime) {
        throw new AppError({
          code: 'VALIDATION',
          messageKey: 'profile.avatarInvalidType',
          safeMessage: 'Seçilen dosya geçerli bir JPEG, PNG veya WebP görseli değil.',
          causeCode: 'AVATAR_INVALID_TYPE',
        });
      }
      const extension = sniffedMime === 'image/png' ? 'png' : sniffedMime === 'image/webp' ? 'webp' : 'jpg';
      const mimeType = sniffedMime;
      const path = `${id}/avatar-${Date.now()}.${extension}`;
      const upload = await client.storage
        .from('avatars')
        .upload(path, buffer, { contentType: mimeType, upsert: true });
      if (upload.error) throw upload.error;

      const current = await this.readProfile(client, id, signal);
      const { data, error } = await client
        .from('profiles')
        .update({ avatar_url: path, revision: current.revision + 1 })
        .eq('id', id)
        .eq('revision', current.revision)
        .select(PROFILE_COLUMNS)
        .abortSignal(signal)
        .maybeSingle();
      if (error) {
        await client.storage.from('avatars').remove([path]);
        throw error;
      }
      if (!data) {
        await client.storage.from('avatars').remove([path]);
        throw conflict();
      }
      const previous = current.avatar_url;
      if (previous && previous !== path && previous.startsWith(`${id}/`)) {
        await client.storage.from('avatars').remove([previous]);
      }
      return mapProfile(data);
    });
  }

  async removeAvatar(expectedId?: string | null): Promise<Result<UserProfile>> {
    return this.forAccount(expectedId, async (client, id, signal) => {
      const current = await this.readProfile(client, id, signal);
      if (!current.avatar_url) return mapProfile(current);
      const previous = current.avatar_url;
      const { data, error } = await client
        .from('profiles')
        .update({ avatar_url: null, revision: current.revision + 1 })
        .eq('id', id)
        .eq('revision', current.revision)
        .select(PROFILE_COLUMNS)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw conflict();
      if (previous.startsWith(`${id}/`)) {
        await client.storage.from('avatars').remove([previous]);
      }
      return mapProfile(data);
    });
  }

  async deleteAccount(input: DeleteAccountInput): Promise<Result<void>> {
    if (!input.confirmationPhrase.trim()) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'profile.deleteConfirmationRequired',
        safeMessage: 'Hesap silme işlemi için onay ifadesi gereklidir.',
        causeCode: 'DELETE_ACCOUNT_VALIDATION',
      }));
    }
    return this.forAccount(undefined, async (client, id) => {
      const { data: sessionData } = await client.auth.getSession();
      const hasEmailIdentity = (sessionData.session?.user.identities ?? [])
        .some((identity) => identity.provider === 'email');
      const email = sessionData.session?.user.email;
      if (hasEmailIdentity) {
        if (!input.reauthTokenOrPassword.trim() || !email) {
          throw new AppError({
            code: 'VALIDATION', messageKey: 'profile.deleteReauthFailed',
            safeMessage: 'Parola doğrulanamadı. Hesap silme talebi oluşturulmadı.',
            causeCode: 'DELETE_ACCOUNT_REAUTH_REQUIRED',
          });
        }
        const { error: reauthError } = await client.auth.signInWithPassword({
          email,
          password: input.reauthTokenOrPassword,
        });
        if (reauthError) {
          throw new AppError({
            code: 'VALIDATION', messageKey: 'profile.deleteReauthFailed',
            safeMessage: 'Parola doğrulanamadı. Hesap silme talebi oluşturulmadı.',
            causeCode: 'DELETE_ACCOUNT_REAUTH_FAILED',
          });
        }
      }
      await createPrivacyRequest(
        id,
        'deletion',
        hasEmailIdentity
          ? 'Reauthenticated in-app account deletion request.'
          : 'OAuth account deletion request pending authorized-team identity verification.',
      );
    });
  }

  clearVisiblePrivateCache(): void {
    this.accountScope.transitionAccount(null, this.options.queryClient);
  }
}
