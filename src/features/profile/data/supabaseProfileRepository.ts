import type { QueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  DeleteAccountInput,
  UpdatePreferencesInput,
  UpdateProfileInput,
  UserPreferences,
  UserProfile,
} from '@/contracts/models';
import type { Database, Json, Tables, TablesUpdate } from '@/data/supabase/database.types';
import {
  sanitizePreferencesUpdate,
  sanitizeProfileUpdate,
  validateAvatarStoragePath,
} from '@/features/profile/domain/profileValidation';
import {
  accountAbortedResult,
  AccountScopeManager,
  defaultAccountScopeManager,
} from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

export interface SupabaseProfileRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly queryClient?: QueryClient;
}

function mapProfileRow(row: Tables<'profiles'>): UserProfile {
  return {
    id: row.id,
    displayName: row.display_name ?? null,
    username: row.username ?? null,
    avatarId: row.avatar_id ?? null,
    avatarUrl: row.avatar_url ?? null,
    bio: row.bio ?? null,
    role: row.role,
    onboardingCompleted: row.onboarding_completed,
    onboardingStep: row.onboarding_step,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPreferencesRow(row: Tables<'user_preferences'>): UserPreferences {
  const interests = Array.isArray(row.interests_json)
    ? row.interests_json.filter((i): i is string => typeof i === 'string')
    : [];

  return {
    profileId: row.profile_id,
    themePreference: row.theme_preference,
    language: row.language,
    timezone: row.tz,
    dailyGoalMinutes: row.daily_goal_minutes,
    level: row.level ?? null,
    interests,
    reminderTime: row.reminder_time ?? null,
    remindersEnabled: row.reminders_enabled,
    notifyCourseUpdates: row.notify_course_updates,
    notifyAchievements: row.notify_achievements,
    notifyMissions: row.notify_missions,
    notifyWeeklySummary: row.notify_weekly_summary,
    reduceMotion: row.reduce_motion,
    fontScale: row.font_scale,
    highContrast: row.high_contrast,
    updatedAt: row.updated_at,
  };
}

/**
 * Profile & Preferences repository enforcing strict field allowlists,
 * avatar Storage owner path isolation, and gated account deletion.
 */
export class SupabaseProfileRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
  private readonly queryClient?: QueryClient;

  constructor(options: SupabaseProfileRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    this.queryClient = options.queryClient;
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
          safeMessage: 'Bu işlem için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    return ok(userId);
  }

  async getProfile(): Promise<Result<UserProfile>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      const { data, error } = await client
        .from('profiles')
        .select('*')
        .eq('id', uidRes.data)
        .maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error || !data) {
        const mapped = mapSupabaseError(error ?? { code: 'P0002' });
        logSafeError(mapped);
        return err(mapped);
      }

      return ok(mapProfileRow(data));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async updateProfile(input: UpdateProfileInput): Promise<Result<UserProfile>> {
    const sanitizedRes = sanitizeProfileUpdate(input as unknown as Record<string, unknown>);
    if (!sanitizedRes.ok) return sanitizedRes;

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    const clean = sanitizedRes.data;
    const updatePayload: TablesUpdate<'profiles'> = {};
    if (clean.displayName !== undefined) updatePayload.display_name = clean.displayName;
    if (clean.username !== undefined) updatePayload.username = clean.username;
    if (clean.avatarId !== undefined) updatePayload.avatar_id = clean.avatarId;
    if (clean.avatarUrl !== undefined) updatePayload.avatar_url = clean.avatarUrl;
    if (clean.bio !== undefined) updatePayload.bio = clean.bio;
    if (clean.onboardingCompleted !== undefined) {
      updatePayload.onboarding_completed = clean.onboardingCompleted;
    }
    if (clean.onboardingStep !== undefined) {
      updatePayload.onboarding_step = clean.onboardingStep;
    }

    try {
      const { data, error } = await client
        .from('profiles')
        .update(updatePayload)
        .eq('id', uidRes.data)
        .select('*')
        .maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error || !data) {
        const mapped = mapSupabaseError(error ?? { code: 'P0002' });
        logSafeError(mapped);
        return err(mapped);
      }

      return ok(mapProfileRow(data));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async getSignedAvatarUrl(storagePath: string, expiresInSeconds = 300): Promise<Result<string>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    const pathRes = validateAvatarStoragePath(uidRes.data, storagePath);
    if (!pathRes.ok) return pathRes;

    try {
      const { data, error } = await client.storage
        .from('user-avatars')
        .createSignedUrl(pathRes.data, expiresInSeconds);

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error || !data?.signedUrl) {
        const mapped = mapSupabaseError(error ?? { code: 'NOT_FOUND' });
        logSafeError(mapped);
        return err(mapped);
      }

      return ok(data.signedUrl);
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async getPreferences(): Promise<Result<UserPreferences>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      const { data, error } = await client
        .from('user_preferences')
        .select('*')
        .eq('profile_id', uidRes.data)
        .maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error || !data) {
        const mapped = mapSupabaseError(error ?? { code: 'P0002' });
        logSafeError(mapped);
        return err(mapped);
      }

      return ok(mapPreferencesRow(data));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async updatePreferences(input: UpdatePreferencesInput): Promise<Result<UserPreferences>> {
    const sanitizedRes = sanitizePreferencesUpdate(input as unknown as Record<string, unknown>);
    if (!sanitizedRes.ok) return sanitizedRes;

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    const clean = sanitizedRes.data;
    const payload: TablesUpdate<'user_preferences'> = {};
    if (clean.themePreference !== undefined) payload.theme_preference = clean.themePreference;
    if (clean.language !== undefined) payload.language = clean.language;
    if (clean.timezone !== undefined) payload.tz = clean.timezone;
    if (clean.dailyGoalMinutes !== undefined) payload.daily_goal_minutes = clean.dailyGoalMinutes;
    if (clean.level !== undefined) payload.level = clean.level;
    if (clean.interests !== undefined) payload.interests_json = [...clean.interests] as Json;
    if (clean.reminderTime !== undefined) payload.reminder_time = clean.reminderTime;
    if (clean.remindersEnabled !== undefined) payload.reminders_enabled = clean.remindersEnabled;
    if (clean.notifyCourseUpdates !== undefined) {
      payload.notify_course_updates = clean.notifyCourseUpdates;
    }
    if (clean.notifyAchievements !== undefined) {
      payload.notify_achievements = clean.notifyAchievements;
    }
    if (clean.notifyMissions !== undefined) payload.notify_missions = clean.notifyMissions;
    if (clean.notifyWeeklySummary !== undefined) {
      payload.notify_weekly_summary = clean.notifyWeeklySummary;
    }
    if (clean.reduceMotion !== undefined) payload.reduce_motion = clean.reduceMotion;
    if (clean.fontScale !== undefined) payload.font_scale = clean.fontScale;
    if (clean.highContrast !== undefined) payload.high_contrast = clean.highContrast;

    try {
      const { data, error } = await client
        .from('user_preferences')
        .update(payload)
        .eq('profile_id', uidRes.data)
        .select('*')
        .maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error || !data) {
        const mapped = mapSupabaseError(error ?? { code: 'P0002' });
        logSafeError(mapped);
        return err(mapped);
      }

      return ok(mapPreferencesRow(data));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  /**
   * Account deletion requires fresh re-authentication, explicit confirmation phrase,
   * and an authorized backend deletion/retention workflow. Never fakes success.
   */
  async deleteAccount(input: DeleteAccountInput): Promise<Result<void>> {
    if (!input.reauthTokenOrPassword.trim() || !input.confirmationPhrase.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'profile.deleteConfirmationRequired',
          safeMessage: 'Hesap silme işlemi için yeniden doğrulama ve onay ifadesi gereklidir.',
          causeCode: 'DELETE_ACCOUNT_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const uidRes = await this.requireUserId(clientRes.data);
    if (!uidRes.ok) return uidRes;

    return err(
      new AppError({
        code: 'FORBIDDEN',
        messageKey: 'profile.deleteAccountWorkflowRequired',
        safeMessage: 'Hesap silme işlemi için sunucu yetkilendirme akışı henüz etkin değil.',
        causeCode: 'DELETE_WORKFLOW_DISABLED',
      }),
    );
  }

  /**
   * Clears visible private cache and transitions account scope on logout
   * without silently wiping pending D3 outbox records.
   */
  clearVisiblePrivateCache(): void {
    this.accountScope.transitionAccount(null, this.queryClient);
  }
}
