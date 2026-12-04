import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';

export interface AppAnnouncement {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly createdAt: string;
}

type AnnouncementRow = { id: string; title: string; body: string; created_at: string };

export async function listAnnouncements(): Promise<AppAnnouncement[]> {
  const result = getSupabaseClient();
  if (!result.ok) return [];
  const client = result.data as unknown as SupabaseClient;
  const { data, error } = await client
    .from('announcements')
    .select('id,title,body,created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return ((data ?? []) as AnnouncementRow[]).map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
  }));
}
