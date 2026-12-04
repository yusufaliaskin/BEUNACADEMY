import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';

function client(): SupabaseClient | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient) : null;
}

export async function logSearchTerm(userId: string, term: string): Promise<void> {
  const c = client();
  if (!c) return;
  const normalized = term.trim().slice(0, 120);
  if (!normalized) return;
  try {
    await c.from('search_history').insert({ profile_id: userId, query: normalized });
  } catch {
    // Search logging must never block the search itself.
  }
}

export async function listRecentServerSearches(userId: string, limit = 10): Promise<string[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c
    .from('search_history')
    .select('query,created_at')
    .eq('profile_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) return [];
  const seen = new Set<string>();
  const items: string[] = [];
  for (const row of (data ?? []) as Array<{ query: string }>) {
    if (!seen.has(row.query)) {
      seen.add(row.query);
      items.push(row.query);
    }
  }
  return items;
}
