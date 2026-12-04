import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';

export interface StudyPlanDay {
  readonly dayOfWeek: number;
  readonly targetMinutes: number;
}

function client(): SupabaseClient | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient) : null;
}

export async function getStudyPlan(userId: string): Promise<StudyPlanDay[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c
    .from('study_plans')
    .select('day_of_week,target_minutes')
    .eq('profile_id', userId)
    .order('day_of_week', { ascending: true });
  if (error) throw error;
  return ((data ?? []) as Array<{ day_of_week: number; target_minutes: number }>).map((row) => ({
    dayOfWeek: row.day_of_week, targetMinutes: row.target_minutes,
  }));
}

export async function setStudyPlanDay(userId: string, dayOfWeek: number, targetMinutes: number): Promise<void> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { error } = await c.from('study_plans').upsert({
    profile_id: userId,
    day_of_week: dayOfWeek,
    target_minutes: targetMinutes,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'profile_id,day_of_week' });
  if (error) throw error;
}
