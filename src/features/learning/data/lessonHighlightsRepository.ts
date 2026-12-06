import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';

export interface LessonHighlight {
  readonly id: string;
  readonly blockId: string;
  readonly snippet: string;
  readonly createdAt: string;
}

const highlightCache = new Map<string, { readonly at: number; readonly value: LessonHighlight[] }>();
const HIGHLIGHT_TTL_MS = 10_000;

function highlightKey(userId: string, lessonId: string): string {
  return `${userId}:${lessonId}`;
}

export function resetLessonHighlightCacheForTests(): void {
  highlightCache.clear();
}

function client(): SupabaseClient | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient) : null;
}

export async function listLessonHighlights(userId: string, lessonId: string): Promise<LessonHighlight[]> {
  const cached = highlightCache.get(highlightKey(userId, lessonId));
  if (cached && Date.now() - cached.at < HIGHLIGHT_TTL_MS) return cached.value;
  const c = client();
  if (!c) return [];
  const { data, error } = await c
    .from('lesson_highlights')
    .select('id,block_id,snippet,created_at')
    .eq('profile_id', userId)
    .eq('lesson_id', lessonId)
    .order('created_at', { ascending: false });
  if (error) return [];
  const value = ((data ?? []) as { id: string; block_id: string; snippet: string; created_at: string }[]).map((row) => ({
    id: row.id, blockId: row.block_id, snippet: row.snippet, createdAt: row.created_at,
  }));
  highlightCache.set(highlightKey(userId, lessonId), { at: Date.now(), value });
  return value;
}

export async function addLessonHighlight(input: {
  userId: string; lessonId: string; blockId: string; snippet: string;
}): Promise<void> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { error } = await c.from('lesson_highlights').upsert({
    profile_id: input.userId,
    lesson_id: input.lessonId,
    block_id: input.blockId,
    snippet: input.snippet.slice(0, 400),
  }, { onConflict: 'profile_id,lesson_id,block_id', ignoreDuplicates: true });
  if (error) throw error;
  highlightCache.delete(highlightKey(input.userId, input.lessonId));
}

export async function deleteLessonHighlight(userId: string, highlightId: string): Promise<void> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { error } = await c.from('lesson_highlights').delete()
    .eq('id', highlightId).eq('profile_id', userId);
  if (error) throw error;
  for (const key of [...highlightCache.keys()]) {
    if (key.startsWith(`${userId}:`)) highlightCache.delete(key);
  }
}
