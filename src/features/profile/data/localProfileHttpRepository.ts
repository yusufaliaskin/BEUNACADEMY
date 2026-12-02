import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { UpdatePreferencesInput, UpdateProfileInput, UserPreferences, UserProfile } from '@/contracts/models';
import { SupabaseProfileRepository } from './supabaseProfileRepository';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface LocalProfileHttpRepositoryOptions {
  readonly baseUrl?: string;
  readonly fetcher?: FetchLike;
}

const INVALID_RESPONSE = new AppError({
  code: 'UNKNOWN',
  messageKey: 'profile.localInvalidResponse',
  safeMessage: 'Profil tercihleri okunamadı.',
});
const NETWORK_ERROR = new AppError({
  code: 'NETWORK',
  messageKey: 'profile.localUnavailable',
  safeMessage: 'Profil hizmetine şu anda ulaşılamıyor.',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapHttpError(status: number): AppError {
  if (status === 401) return new AppError({ code: 'AUTH_REQUIRED', messageKey: 'profile.sessionRequired', safeMessage: 'Bu işlem için oturum açmanız gerekiyor.' });
  if (status === 403) return new AppError({ code: 'FORBIDDEN', messageKey: 'profile.forbidden', safeMessage: 'Bu işlem için yetkiniz yok.' });
  if (status === 400) return new AppError({ code: 'VALIDATION', messageKey: 'profile.invalidInput', safeMessage: 'Geçersiz tercih güncellemesi.' });
  if (status === 409) return new AppError({ code: 'CONFLICT', messageKey: 'profile.conflict', safeMessage: 'Tercihler başka bir işlemle değişti.' });
  return status >= 500 ? NETWORK_ERROR : INVALID_RESPONSE;
}

function parseProfile(value: unknown): UserProfile | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || value.id.length === 0) return null;
  if (typeof value.displayName !== 'string' || value.displayName.length === 0) return null;
  if (value.role !== 'admin' && value.role !== 'user' && value.role !== 'creator' && value.role !== 'moderator') return null;
  if (typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string') return null;
  return {
    id: value.id as UserProfile['id'],
    displayName: value.displayName,
    username: typeof value.username === 'string' ? value.username : null,
    avatarId: typeof value.avatarId === 'string' ? value.avatarId : null,
    avatarUrl: typeof value.avatarUrl === 'string' ? value.avatarUrl : null,
    bio: typeof value.bio === 'string' ? value.bio : null,
    role: value.role,
    onboardingCompleted: value.onboardingCompleted === true,
    onboardingStep: typeof value.onboardingStep === 'number' ? value.onboardingStep : 3,
    createdAt: value.createdAt as UserProfile['createdAt'],
    updatedAt: value.updatedAt as UserProfile['updatedAt'],
  };
}

function parsePreferences(value: unknown): UserPreferences | null {
  if (!isRecord(value)) return null;
  if (typeof value.profileId !== 'string' || value.profileId.length === 0) return null;
  if (value.themePreference !== 'system' && value.themePreference !== 'light' && value.themePreference !== 'dark') return null;
  if (typeof value.language !== 'string' || typeof value.timezone !== 'string') return null;
  if (typeof value.dailyGoalMinutes !== 'number' || !Number.isInteger(value.dailyGoalMinutes)) return null;
  if (typeof value.remindersEnabled !== 'boolean' || typeof value.notifyCourseUpdates !== 'boolean') return null;
  if (typeof value.notifyAchievements !== 'boolean' || typeof value.notifyMissions !== 'boolean') return null;
  if (typeof value.notifyWeeklySummary !== 'boolean' || typeof value.reduceMotion !== 'boolean') return null;
  if (typeof value.fontScale !== 'number' || typeof value.highContrast !== 'boolean') return null;
  if (typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))) return null;
  return {
    profileId: value.profileId as UserPreferences['profileId'],
    themePreference: value.themePreference,
    language: value.language,
    timezone: value.timezone as UserPreferences['timezone'],
    dailyGoalMinutes: value.dailyGoalMinutes,
    level: typeof value.level === 'string' ? value.level : null,
    interests: Array.isArray(value.interests) ? value.interests.filter((item): item is string => typeof item === 'string') : [],
    reminderTime: typeof value.reminderTime === 'string' ? value.reminderTime : null,
    remindersEnabled: value.remindersEnabled,
    notifyCourseUpdates: value.notifyCourseUpdates,
    notifyAchievements: value.notifyAchievements,
    notifyMissions: value.notifyMissions,
    notifyWeeklySummary: value.notifyWeeklySummary,
    reduceMotion: value.reduceMotion,
    fontScale: value.fontScale,
    highContrast: value.highContrast,
    updatedAt: value.updatedAt as UserPreferences['updatedAt'],
  };
}

/** Local-authority preferences adapter preserving the Supabase profile repository contract. */
export class LocalProfileHttpRepository extends SupabaseProfileRepository {
  private readonly basePath: string;
  private readonly fetcher: FetchLike;

  constructor(options: LocalProfileHttpRepositoryOptions = {}) {
    super();
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
    const baseUrl = options.baseUrl ?? '';
    if (baseUrl) {
      let parsed: URL;
      try { parsed = new URL(baseUrl); } catch { throw new Error('Local profile URL must be loopback.'); }
      if (parsed.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(parsed.hostname) || !parsed.port || parsed.username || parsed.password) {
        throw new Error('Local profile URL must be loopback.');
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

  override async getPreferences(): Promise<Result<UserPreferences>> {
    const response = await this.request('/api/me/preferences', 'GET');
    if (!response.ok) return response;
    const parsed = parsePreferences(response.data);
    return parsed ? ok(parsed) : err(INVALID_RESPONSE);
  }

  override async updatePreferences(input: UpdatePreferencesInput): Promise<Result<UserPreferences>> {
    const body: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) body[key] = value;
    }
    if (Object.keys(body).length === 0) return this.getPreferences();
    const response = await this.request('/api/me/preferences', 'PUT', body);
    if (!response.ok) return response;
    const parsed = parsePreferences(response.data);
    return parsed ? ok(parsed) : err(INVALID_RESPONSE);
  }

  override async getProfile(): Promise<Result<UserProfile>> {
    const response = await this.request('/api/me/profile', 'GET');
    if (!response.ok) return response;
    const parsed = parseProfile(response.data);
    return parsed ? ok(parsed) : err(INVALID_RESPONSE);
  }

  override async updateProfile(input: UpdateProfileInput): Promise<Result<UserProfile>> {
    if (typeof input.displayName !== 'string' || !input.displayName.trim()) {
      return err(new AppError({ code: 'VALIDATION', messageKey: 'profile.invalidInput', safeMessage: 'Görünen ad zorunludur.' }));
    }
    const response = await this.request('/api/me/profile', 'PUT', { displayName: input.displayName.trim() });
    if (!response.ok) return response;
    const parsed = parseProfile(response.data);
    return parsed ? ok(parsed) : err(INVALID_RESPONSE);
  }
}