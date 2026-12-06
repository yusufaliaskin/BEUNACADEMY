import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';

export interface StudyProgress {
  readonly todayMinutes: number;
  readonly weekMinutes: number;
  readonly dailyGoalMinutes: number;
  readonly weeklyGoalMinutes: number;
  readonly dailyGoalMet: boolean;
  readonly weeklyGoalMet: boolean;
}

const DEFAULT_PROGRESS: StudyProgress = {
  todayMinutes: 0,
  weekMinutes: 0,
  dailyGoalMinutes: 15,
  weeklyGoalMinutes: 0,
  dailyGoalMet: false,
  weeklyGoalMet: false,
};

function client(): SupabaseClient | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient) : null;
}

function toProgress(value: unknown, fallback: StudyProgress): StudyProgress {
  if (!value || typeof value !== 'object') return fallback;
  const row = value as Record<string, unknown>;
  const number = (key: string, base: number) => {
    const parsed = Number(row[key]);
    return Number.isFinite(parsed) ? parsed : base;
  };
  return {
    todayMinutes: number('today_minutes', fallback.todayMinutes),
    weekMinutes: number('week_minutes', fallback.weekMinutes),
    dailyGoalMinutes: number('daily_goal_minutes', fallback.dailyGoalMinutes),
    weeklyGoalMinutes: number('weekly_goal_minutes', fallback.weeklyGoalMinutes),
    dailyGoalMet: Boolean(row.daily_goal_met ?? fallback.dailyGoalMet),
    weeklyGoalMet: Boolean(row.weekly_goal_met ?? fallback.weeklyGoalMet),
  };
}

function localDay(timeZone: string, date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-CA').format(date);
  }
}

function weekStart(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

/**
 * Records an active foreground study chunk. The server enforces 1–60 minutes,
 * per-operation idempotency and the user's own timezone.
 */
export async function recordStudyMinutes(
  minutes: number,
  operationId: string,
  lessonId?: string | null,
): Promise<StudyProgress | null> {
  const c = client();
  if (!c) return null;
  const { data, error } = await c.rpc('record_study_session', {
    p_minutes: minutes,
    p_operation_id: operationId,
    ...(lessonId ? { p_lesson_id: lessonId } : {}),
  });
  if (error) throw error;
  return toProgress(data, DEFAULT_PROGRESS);
}


const settingsMemo = new Map<string, { readonly at: number; readonly value: { timezone: string | null; daily_goal_minutes: number | null; weekly_goal_minutes: number | null } | null }>();
const SETTINGS_TTL_MS = 10_000;

export function resetStudySettingsCacheForTests(): void {
  settingsMemo.clear();
}

async function loadSettings(userId: string, c: ReturnType<typeof client>) {
  const cached = settingsMemo.get(userId);
  if (cached && Date.now() - cached.at < SETTINGS_TTL_MS) return cached.value;
  if (!c) return null;
  const settings = await c
    .from('user_settings')
    .select('timezone,daily_goal_minutes,weekly_goal_minutes')
    .eq('profile_id', userId)
    .maybeSingle();
  if (settings.error) throw settings.error;
  const value = settings.data as { timezone: string | null; daily_goal_minutes: number | null; weekly_goal_minutes: number | null } | null;
  settingsMemo.set(userId, { at: Date.now(), value });
  return value;
}

export async function getStudyProgress(userId: string): Promise<StudyProgress> {
  const c = client();
  if (!c) return DEFAULT_PROGRESS;

  const row = await loadSettings(userId, c);
  const timeZone = row?.timezone || 'Europe/Istanbul';
  const dailyGoalMinutes = row?.daily_goal_minutes ?? 15;
  const weeklyGoalMinutes = row?.weekly_goal_minutes ?? 0;

  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const sessions = await c
    .from('study_sessions')
    .select('minutes,occurred_at')
    .eq('profile_id', userId)
    .gte('occurred_at', since);
  if (sessions.error) throw sessions.error;

  const today = localDay(timeZone);
  const start = weekStart(today);
  let todayMinutes = 0;
  let weekMinutes = 0;
  for (const session of (sessions.data ?? []) as { minutes: number; occurred_at: string }[]) {
    const day = localDay(timeZone, new Date(session.occurred_at));
    if (day === today) todayMinutes += session.minutes;
    if (day >= start && day <= today) weekMinutes += session.minutes;
  }

  return {
    todayMinutes,
    weekMinutes,
    dailyGoalMinutes,
    weeklyGoalMinutes,
    dailyGoalMet: todayMinutes >= dailyGoalMinutes,
    weeklyGoalMet: weeklyGoalMinutes > 0 && weekMinutes >= weeklyGoalMinutes,
  };
}

/** Aggregates real study minutes per local calendar day for the account's timezone. */
export async function getStudyMinutesByDay(userId: string): Promise<Record<string, number>> {
  const c = client();
  if (!c) return {};
  const row = await loadSettings(userId, c);
  const timeZone = row?.timezone || 'Europe/Istanbul';
  const since = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const sessions = await c
    .from('study_sessions')
    .select('minutes,occurred_at')
    .eq('profile_id', userId)
    .gte('occurred_at', since);
  if (sessions.error) throw sessions.error;
  const byDay: Record<string, number> = {};
  for (const session of (sessions.data ?? []) as { minutes: number; occurred_at: string }[]) {
    const day = localDay(timeZone, new Date(session.occurred_at));
    byDay[day] = (byDay[day] ?? 0) + session.minutes;
  }
  return byDay;
}
