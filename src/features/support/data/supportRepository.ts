import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';

export type SupportCategory = 'technical' | 'feature' | 'account' | 'content' | 'other';
export type SupportStatus = 'open' | 'in_review' | 'answered' | 'resolved' | 'closed';

export interface SupportRequest {
  readonly id: string;
  readonly userId: string;
  readonly category: SupportCategory;
  readonly subject: string;
  readonly description: string;
  readonly status: SupportStatus;
  readonly adminResponse: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

type SupportRow = {
  id: string; user_id: string; category: string; subject: string; description: string;
  status: string; admin_response: string | null; created_at: string; updated_at: string;
};

type SupportDb = { public: { Tables: { support_requests: {
  Row: SupportRow;
  Insert: { user_id: string; category: string; subject: string; description: string };
  Update: Partial<{ status: string; admin_response: string | null; updated_at: string }>;
  Relationships: [];
} }; Views: Record<never, never>; Functions: Record<never, never> } };

function client(): SupabaseClient<SupportDb> | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient<SupportDb>) : null;
}

export async function listSupportStudentNames(userIds: readonly string[]): Promise<Record<string, string>> {
  const c = client() as unknown as SupabaseClient | null;
  if (!c || userIds.length === 0) return {};
  const ids = [...new Set(userIds)];
  const { data, error } = await c.from('profiles').select('id,display_name,username').in('id', ids);
  if (error) return {};
  const rows = (data ?? []) as Array<{ id: string; display_name: string | null; username: string | null }>;
  return Object.fromEntries(rows.map((row) => [row.id, row.display_name ?? row.username ?? row.id.slice(0, 8)]));
}

function mapRow(row: SupportRow): SupportRequest {
  return {
    id: row.id, userId: row.user_id, category: row.category as SupportCategory, subject: row.subject,
    description: row.description, status: row.status as SupportStatus,
    adminResponse: row.admin_response, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

export async function listMySupportRequests(userId: string): Promise<SupportRequest[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c.from('support_requests').select('*').eq('user_id', userId).order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(mapRow);
}

export async function createSupportRequest(
  userId: string,
  input: { category: SupportCategory; subject: string; description: string },
): Promise<SupportRequest> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { data, error } = await c
    .from('support_requests')
    .insert({ user_id: userId, category: input.category, subject: input.subject.trim(), description: input.description.trim() })
    .select('*')
    .single();
  if (error) throw error;
  return mapRow(data);
}

export async function listAllSupportRequests(): Promise<SupportRequest[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c.from('support_requests').select('*').order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []).map(mapRow);
}

export async function updateSupportRequest(
  id: string,
  input: { status?: SupportStatus; adminResponse?: string | null },
): Promise<void> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { error } = await c
    .from('support_requests')
    .update({
      ...(input.status ? { status: input.status } : {}),
      ...(input.adminResponse !== undefined ? { admin_response: input.adminResponse } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) throw error;
}
