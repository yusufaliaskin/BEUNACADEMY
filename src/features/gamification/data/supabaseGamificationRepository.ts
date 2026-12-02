import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  Achievement,
  IanaTimezone,
  IsoDateKey,
  IsoUtcTimestamp,
  LearnerProgressSummary,
  Mission,
  MissionProgress,
  PaginatedResult,
  StreakDay,
  StreakSummary,
  UserId,
  UserLevel,
  XpTransaction,
} from '@/contracts/models';
import type { PersonalRepository } from '@/contracts/repositories';
import type { Database, Tables } from '@/data/supabase/database.types';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

const DEFAULT_TIMEZONE: IanaTimezone = 'Europe/Istanbul';
const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 50;

export type GamificationRepository = Pick<
  PersonalRepository,
  'getProgressSummary' | 'getXpLedger' | 'getStreakSummary'
> & {
  getMissions(): Promise<Result<readonly (Mission & { readonly progress: MissionProgress | null })[]>>;
  getAchievements(): Promise<
    Result<readonly (Achievement & { readonly unlockedAt: IsoUtcTimestamp | null })[]>
  >;
};

export interface SupabaseGamificationRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly now?: () => Date;
}

export interface IsoWeekBounds {
  readonly timezone: IanaTimezone;
  readonly todayKey: IsoDateKey;
  readonly weekStartKey: IsoDateKey;
  readonly weekEndKey: IsoDateKey;
  readonly weekDayKeys: readonly IsoDateKey[];
}

function resolveValidTimezone(tz: string | null | undefined): IanaTimezone {
  const candidate = tz?.trim() || DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function addDaysToIsoKey(dateKey: IsoDateKey, deltaDays: number): IsoDateKey {
  const [y, m, d] = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  const utcDate = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  const yy = utcDate.getUTCFullYear();
  const mm = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Computes ISO 8601 Monday-start week bounds (`YYYY-MM-DD`) in the user's configured
 * IANA timezone, avoiding UTC midnight drift on day/week transitions.
 */
export function getIsoWeekBoundsInTimezone(
  nowUtc: Date,
  rawTimezone: IanaTimezone = DEFAULT_TIMEZONE,
): IsoWeekBounds {
  const timezone = resolveValidTimezone(rawTimezone);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });
  const parts = formatter.formatToParts(nowUtc);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  const weekdayShort = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';

  const todayKey: IsoDateKey = `${year}-${month}-${day}`;
  const weekdayMap: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  const offsetFromMonday = weekdayMap[weekdayShort] ?? 0;
  const weekStartKey = addDaysToIsoKey(todayKey, -offsetFromMonday);
  const weekDayKeys: IsoDateKey[] = [];
  for (let i = 0; i < 7; i++) {
    weekDayKeys.push(addDaysToIsoKey(weekStartKey, i));
  }
  const weekEndKey = weekDayKeys[6]!;

  return {
    timezone,
    todayKey,
    weekStartKey,
    weekEndKey,
    weekDayKeys,
  };
}

function mapXpTransactionRow(row: Tables<'xp_transactions'>): XpTransaction {
  return {
    id: row.id,
    profileId: row.profile_id,
    eventKey: row.event_key,
    amount: row.amount,
    reason: row.reason ?? null,
    courseId: row.course_id ?? null,
    createdAt: row.created_at,
  };
}

function mapStreakDayRow(row: Tables<'streak_days'>): StreakDay {
  return {
    id: row.id,
    profileId: row.profile_id,
    day: row.day,
    minutes: row.minutes,
    lessonsCompleted: row.lessons_completed,
    xpEarned: row.xp_earned,
    goalMet: row.goal_met,
  };
}

function mapMissionRow(
  row: Tables<'missions'>,
  progressRow: Tables<'mission_progress'> | undefined,
): Mission & { readonly progress: MissionProgress | null } {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    description: row.description ?? null,
    type: row.type,
    target: row.target,
    xpReward: row.xp_reward,
    icon: row.icon ?? null,
    active: row.active,
    period: row.period,
    progress: progressRow
      ? {
          id: progressRow.id,
          profileId: progressRow.profile_id,
          missionId: progressRow.mission_id,
          progress: progressRow.progress,
          completed: progressRow.completed,
          completedAt: progressRow.completed_at ?? null,
        }
      : null,
  };
}

function mapAchievementRow(
  row: Tables<'achievements'>,
  unlockedRow: Tables<'user_achievements'> | undefined,
): Achievement & { readonly unlockedAt: IsoUtcTimestamp | null } {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    description: row.description ?? null,
    icon: row.icon ?? null,
    conditionType: row.condition_type,
    conditionTarget: row.condition_target,
    xpReward: row.xp_reward,
    tier: row.tier,
    unlockedAt: unlockedRow?.unlocked_at ?? null,
  };
}

/**
 * Strictly read-only, server-authoritative gamification repository.
 * Exposes zero client XP, streak, or achievement mutation methods.
 */
export class SupabaseGamificationRepository implements GamificationRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
  private readonly now: () => Date;

  constructor(options: SupabaseGamificationRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    this.now = options.now ?? (() => new Date());
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    if (this.injectedClient) {
      return ok(this.injectedClient);
    }
    return getSupabaseClient();
  }

  private isStale(epoch: number, signal: AbortSignal): boolean {
    return signal.aborted || epoch !== this.accountScope.getEpoch();
  }

  private abortedResult<T>(): Result<T> {
    return err(
      new AppError({
        code: 'NETWORK',
        messageKey: 'error.aborted',
        safeMessage: 'İstek hesap değişikliği nedeniyle iptal edildi.',
        retryable: false,
        causeCode: 'ABORT_ERR',
      }),
    );
  }

  private async requireUserId(client: SupabaseClient<Database>): Promise<Result<UserId>> {
    const { data, error } = await client.auth.getSession();
    if (error) {
      return err(mapSupabaseError(error));
    }
    const uid = data.session?.user?.id ?? null;
    if (!uid) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'İlerleme verileri için oturum açmanız gerekiyor.',
          retryable: false,
          causeCode: '28000',
        }),
      );
    }
    return ok(uid);
  }

  async getXpLedger(
    input: { readonly cursor?: string | null; readonly limit?: number } = {},
  ): Promise<Result<PaginatedResult<XpTransaction>>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const limit = Math.min(MAX_PAGE_LIMIT, Math.max(1, Math.trunc(input.limit ?? DEFAULT_PAGE_LIMIT)));
    const offset = input.cursor ? Math.max(0, Number.parseInt(input.cursor, 10) || 0) : 0;

    try {
      const { data, error } = await client
        .from('xp_transactions')
        .select('*')
        .eq('profile_id', userRes.data)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit);

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      const rows = data ?? [];
      const hasMore = rows.length > limit;
      const pageRows = hasMore ? rows.slice(0, limit) : rows;
      const nextCursor = hasMore ? String(offset + limit) : null;

      return ok({
        items: pageRows.map(mapXpTransactionRow),
        nextCursor,
        hasMore,
      });
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async getStreakSummary(): Promise<Result<StreakSummary>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const userId = userRes.data;

    try {
      const { data: prefsRow, error: prefsErr } = await client
        .from('user_preferences')
        .select('tz')
        .eq('profile_id', userId)
        .maybeSingle();

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (prefsErr) {
        const mapped = mapSupabaseError(prefsErr);
        logSafeError(mapped);
        return err(mapped);
      }

      const bounds = getIsoWeekBoundsInTimezone(this.now(), prefsRow?.tz ?? DEFAULT_TIMEZONE);

      const [weekDaysRes, currentStreakRes, longestStreakRes] = await Promise.all([
        client
          .from('streak_days')
          .select('*')
          .eq('profile_id', userId)
          .gte('day', bounds.weekStartKey)
          .lte('day', bounds.weekEndKey)
          .order('day', { ascending: true }),
        client.rpc('current_streak', { p_profile: userId }),
        client.rpc('longest_streak', { p_profile: userId }),
      ]);

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (weekDaysRes.error) return err(mapSupabaseError(weekDaysRes.error));
      if (currentStreakRes.error) return err(mapSupabaseError(currentStreakRes.error));
      if (longestStreakRes.error) return err(mapSupabaseError(longestStreakRes.error));

      const dayMap = new Map<string, StreakDay>();
      for (const row of weekDaysRes.data ?? []) {
        dayMap.set(row.day, mapStreakDayRow(row));
      }

      const weeklyDays: StreakDay[] = bounds.weekDayKeys.map(
        (dayKey) =>
          dayMap.get(dayKey) ?? {
            id: `empty:${dayKey}`,
            profileId: userId,
            day: dayKey,
            minutes: 0,
            lessonsCompleted: 0,
            xpEarned: 0,
            goalMet: false,
          },
      );

      return ok({
        currentStreak: typeof currentStreakRes.data === 'number' ? currentStreakRes.data : 0,
        longestStreak: typeof longestStreakRes.data === 'number' ? longestStreakRes.data : 0,
        timezone: bounds.timezone,
        weeklyDays,
      });
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async getMissions(): Promise<
    Result<readonly (Mission & { readonly progress: MissionProgress | null })[]>
  > {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    try {
      const [missionsRes, progressRes] = await Promise.all([
        client.from('missions').select('*').eq('active', true),
        client.from('mission_progress').select('*').eq('profile_id', userRes.data),
      ]);

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (missionsRes.error) return err(mapSupabaseError(missionsRes.error));
      if (progressRes.error) return err(mapSupabaseError(progressRes.error));

      const progressMap = new Map(
        (progressRes.data ?? []).map((p) => [p.mission_id, p]),
      );

      return ok(
        (missionsRes.data ?? []).map((m) => mapMissionRow(m, progressMap.get(m.id))),
      );
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async getAchievements(): Promise<
    Result<readonly (Achievement & { readonly unlockedAt: IsoUtcTimestamp | null })[]>
  > {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    try {
      const [achRes, userAchRes] = await Promise.all([
        client.from('achievements').select('*'),
        client.from('user_achievements').select('*').eq('profile_id', userRes.data),
      ]);

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (achRes.error) return err(mapSupabaseError(achRes.error));
      if (userAchRes.error) return err(mapSupabaseError(userAchRes.error));

      const unlockedMap = new Map(
        (userAchRes.data ?? []).map((ua) => [ua.achievement_id, ua]),
      );

      return ok(
        (achRes.data ?? []).map((a) => mapAchievementRow(a, unlockedMap.get(a.id))),
      );
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async getProgressSummary(): Promise<Result<LearnerProgressSummary>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const userId = userRes.data;
    const thirtyDaysAgoKey = addDaysToIsoKey(
      getIsoWeekBoundsInTimezone(this.now()).todayKey,
      -30,
    );

    try {
      const [levelRes, streakRes, activityRes, missionsRes, achievementsRes] =
        await Promise.all([
          client.from('user_levels').select('*').eq('profile_id', userId).maybeSingle(),
          this.getStreakSummary(),
          client
            .from('learning_activity')
            .select('minutes')
            .eq('profile_id', userId)
            .gte('day', thirtyDaysAgoKey),
          this.getMissions(),
          this.getAchievements(),
        ]);

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (levelRes.error) return err(mapSupabaseError(levelRes.error));
      if (!streakRes.ok) return streakRes;
      if (activityRes.error) return err(mapSupabaseError(activityRes.error));
      if (!missionsRes.ok) return missionsRes;
      if (!achievementsRes.ok) return achievementsRes;

      const level: UserLevel = levelRes.data
        ? {
            profileId: levelRes.data.profile_id,
            level: levelRes.data.level,
            totalXp: levelRes.data.total_xp,
            title: levelRes.data.title,
            updatedAt: levelRes.data.updated_at,
          }
        : {
            profileId: userId,
            level: 1,
            totalXp: 0,
            title: 'Başlangıç',
            updatedAt: this.now().toISOString(),
          };

      const totalMinutesLast30Days = (activityRes.data ?? []).reduce(
        (sum, row) => sum + (typeof row.minutes === 'number' ? row.minutes : 0),
        0,
      );

      return ok({
        level,
        streak: streakRes.data,
        totalMinutesLast30Days,
        missions: missionsRes.data,
        achievements: achievementsRes.data,
      });
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
