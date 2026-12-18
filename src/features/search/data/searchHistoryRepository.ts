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
