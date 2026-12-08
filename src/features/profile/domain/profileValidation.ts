import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { UpdatePreferencesInput, UpdateProfileInput } from '@/contracts/models';
import { validatePersonName } from '@/features/auth/domain/accountValidation';

const ALLOWED_PROFILE_KEYS = new Set<string>([
  'firstName',
  'lastName',
  'displayName',
  'username',
  'avatarId',
  'avatarUrl',
  'bio',
  'onboardingCompleted',
  'onboardingStep',
]);

const FORBIDDEN_PRIVILEGED_KEYS = new Set<string>([
  'role',
  'totalXp',
  'total_xp',
  'level',
  'id',
  'profile_id',
]);

const ALLOWED_PREFERENCE_KEYS = new Set<string>([
  'themePreference',
  'language',
  'timezone',
  'dailyGoalMinutes',
  'level',
  'interests',
  'reminderTime',
  'reminderDays',
  'remindersEnabled',
  'notifyCourseUpdates',
  'notifyAnnouncements',
  'notifyNewCourses',
  'notifyAchievements',
  'notifyMissions',
  'notifyWeeklySummary',
  'reduceMotion',
  'fontScale',
  'highContrast',
  'weeklyGoalMinutes',
  'autoNextLesson',
  'defaultVideoSpeed',
  'readingTheme',
  'reduceTransparency',
  'hapticsEnabled',
  'liquidGlassMode',
]);

/**
 * Validates and filters profile update fields against a strict client allowlist.
 * Explicitly rejects privileged escalation fields (`role`, `total_xp`, `level`, `id`).
 */
export function sanitizeProfileUpdate(
  rawInput: Record<string, unknown>,
): Result<UpdateProfileInput> {
  for (const key of Object.keys(rawInput)) {
    if (FORBIDDEN_PRIVILEGED_KEYS.has(key)) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'profile.forbiddenField',
          safeMessage: 'Bu profil alanı istemci tarafından değiştirilemez.',
          causeCode: 'PROFILE_PRIVILEGED_FIELD',
        }),
      );
    }
    if (!ALLOWED_PROFILE_KEYS.has(key)) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'profile.unknownField',
          safeMessage: 'Geçersiz profil alanı.',
          causeCode: 'PROFILE_UNKNOWN_FIELD',
        }),
      );
    }
  }

  const sanitized: Record<string, unknown> = {};
  if (rawInput.firstName !== undefined || rawInput.lastName !== undefined) {
    const name = validatePersonName({
      firstName: typeof rawInput.firstName === 'string' ? rawInput.firstName : '',
      lastName: typeof rawInput.lastName === 'string' ? rawInput.lastName : '',
    });
    if (!name.ok) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'profile.invalidName',
          safeMessage: name.errors.firstName ?? name.errors.lastName ?? 'Ad ve soyad geçerli olmalıdır.',
          causeCode: 'INVALID_PERSON_NAME',
        }),
      );
    }
    sanitized.firstName = name.firstName;
    sanitized.lastName = name.lastName;
  }
  if (rawInput.displayName !== undefined) {
    if (typeof rawInput.displayName !== 'string' || rawInput.displayName.trim().length === 0) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'profile.invalidDisplayName',
          safeMessage: 'Görünen ad boş olamaz.',
          causeCode: 'INVALID_DISPLAY_NAME',
        }),
      );
    }
    sanitized.displayName = rawInput.displayName.trim();
  }
  if (rawInput.username !== undefined) sanitized.username = rawInput.username;
  if (rawInput.avatarId !== undefined) sanitized.avatarId = rawInput.avatarId;
  if (rawInput.avatarUrl !== undefined) sanitized.avatarUrl = rawInput.avatarUrl;
  if (rawInput.bio !== undefined) sanitized.bio = rawInput.bio;
  if (rawInput.onboardingCompleted !== undefined) {
    sanitized.onboardingCompleted = Boolean(rawInput.onboardingCompleted);
  }
  if (rawInput.onboardingStep !== undefined) {
    sanitized.onboardingStep = Number(rawInput.onboardingStep);
  }

  return ok(sanitized as UpdateProfileInput);
}

/** Validates preference fields against allowlist and safe numeric bounds. */
export function sanitizePreferencesUpdate(
  rawInput: Record<string, unknown>,
): Result<UpdatePreferencesInput> {
  for (const key of Object.keys(rawInput)) {
    if (!ALLOWED_PREFERENCE_KEYS.has(key)) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'preferences.unknownField',
          safeMessage: 'Geçersiz tercih alanı.',
          causeCode: 'PREFERENCES_UNKNOWN_FIELD',
        }),
      );
    }
  }

  if (rawInput.timezone !== undefined) {
    if (typeof rawInput.timezone !== 'string') {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'preferences.invalidTimezone',
          safeMessage: 'Geçersiz saat dilimi.',
          causeCode: 'INVALID_TIMEZONE',
        }),
      );
    }
    try {
      Intl.DateTimeFormat(undefined, { timeZone: rawInput.timezone });
    } catch {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'preferences.invalidTimezone',
          safeMessage: 'Geçersiz saat dilimi.',
          causeCode: 'INVALID_TIMEZONE',
        }),
      );
    }
  }

  if (rawInput.dailyGoalMinutes !== undefined) {
    const mins = Number(rawInput.dailyGoalMinutes);
    if (!Number.isFinite(mins) || mins < 5 || mins > 480) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'preferences.invalidDailyGoal',
          safeMessage: 'Günlük hedef 5 ile 480 dakika arasında olmalıdır.',
          causeCode: 'INVALID_DAILY_GOAL',
        }),
      );
    }
  }

  if (rawInput.weeklyGoalMinutes !== undefined) {
    const mins = Number(rawInput.weeklyGoalMinutes);
    if (!Number.isFinite(mins) || mins < 0 || mins > 10080) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'preferences.invalidWeeklyGoal',
        safeMessage: 'Haftalık hedef 0 ile 10080 dakika arasında olmalıdır.', causeCode: 'INVALID_WEEKLY_GOAL',
      }));
    }
  }
  if (rawInput.defaultVideoSpeed !== undefined) {
    const speed = Number(rawInput.defaultVideoSpeed);
    if (!Number.isFinite(speed) || speed < 0.5 || speed > 2) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'preferences.invalidVideoSpeed',
        safeMessage: 'Video hızı 0.5x ile 2x arasında olmalıdır.', causeCode: 'INVALID_VIDEO_SPEED',
      }));
    }
  }
  if (rawInput.readingTheme !== undefined && !['system', 'light', 'dark', 'sepia'].includes(String(rawInput.readingTheme))) {
    return err(new AppError({
      code: 'VALIDATION', messageKey: 'preferences.invalidReadingTheme',
      safeMessage: 'Geçersiz okuma teması.', causeCode: 'INVALID_READING_THEME',
    }));
  }
  if (rawInput.liquidGlassMode !== undefined && !['full', 'reduced', 'flat'].includes(String(rawInput.liquidGlassMode))) {
    return err(new AppError({
      code: 'VALIDATION', messageKey: 'preferences.invalidGlassMode',
      safeMessage: 'Geçersiz görünüm modu.', causeCode: 'INVALID_GLASS_MODE',
    }));
  }
  if (rawInput.reminderTime !== undefined && rawInput.reminderTime !== null) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(rawInput.reminderTime))) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'preferences.invalidReminderTime',
        safeMessage: 'Hatırlatma saati SS:DD biçiminde olmalıdır.', causeCode: 'INVALID_REMINDER_TIME',
      }));
    }
  }
  if (rawInput.reminderDays !== undefined) {
    const value = String(rawInput.reminderDays);
    if (!/^([1-7](,[1-7])*)?$/.test(value)) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'preferences.invalidReminderDays',
        safeMessage: 'Hatırlatma günleri 1-7 arasında virgülle ayrılmalıdır.', causeCode: 'INVALID_REMINDER_DAYS',
      }));
    }
  }
  return ok(rawInput as UpdatePreferencesInput);
}

/**
 * Ensures avatar Storage paths strictly reside under `${userId}/...`
 * and blocks path traversal (`..`, backslashes, or foreign prefixes).
 */
export function validateAvatarStoragePath(userId: string, path: string): Result<string> {
  if (!userId.trim() || !path.trim()) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'profile.invalidAvatarPath',
        safeMessage: 'Geçersiz avatar dosya yolu.',
        causeCode: 'AVATAR_PATH_EMPTY',
      }),
    );
  }

  if (path.includes('\\') || path.includes('..') || path.startsWith('/')) {
    return err(
      new AppError({
        code: 'FORBIDDEN',
        messageKey: 'profile.avatarTraversalBlocked',
        safeMessage: 'Güvenlik nedeniyle avatar dosya yolu reddedildi.',
        causeCode: 'AVATAR_PATH_TRAVERSAL',
      }),
    );
  }

  if (!path.startsWith(`${userId}/`) || path.length <= userId.length + 1) {
    return err(
      new AppError({
        code: 'FORBIDDEN',
        messageKey: 'profile.avatarOwnershipRequired',
        safeMessage: 'Yalnızca kendi kullanıcı klasörünüzdeki avatarlara erişebilirsiniz.',
        causeCode: 'AVATAR_OWNERSHIP_MISMATCH',
      }),
    );
  }

  return ok(path);
}
