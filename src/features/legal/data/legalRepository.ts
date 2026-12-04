import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';

export interface LegalDocument {
  readonly id: string;
  readonly documentType: 'terms' | 'privacy' | 'kvkk';
  readonly version: number;
  readonly title: string;
  readonly content: string;
  readonly locale: string;
  readonly effectiveAt: string | null;
  readonly publishedAt: string | null;
}

export interface LegalAcceptance {
  readonly documentId: string;
  readonly acceptedAt: string;
}

type LegalDb = { public: { Tables: {
  legal_documents: { Row: { id: string; document_type: string; version: number; title: string; content: string; locale: string; effective_at: string | null; published_at: string | null; status: string }; Insert: never; Update: never; Relationships: [] };
  user_legal_acceptances: { Row: { id: string; user_id: string; document_id: string; accepted_at: string }; Insert: { user_id: string; document_id: string }; Update: never; Relationships: [] };
}; Views: Record<never, never>; Functions: Record<never, never> } };

export function latestPublishedRows<
  T extends { readonly document_type: string; readonly locale: string; readonly version: number },
>(rows: readonly T[]): T[] {
  const latest = new Map<string, T>();
  for (const row of rows) {
    const key = `${row.document_type}:${row.locale}`;
    const current = latest.get(key);
    if (!current || row.version > current.version) latest.set(key, row);
  }
  return [...latest.values()];
}

function client(): SupabaseClient<LegalDb> | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient<LegalDb>) : null;
}

export async function listPublishedLegalDocuments(): Promise<LegalDocument[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c.from('legal_documents').select('*').eq('status', 'published').order('document_type').order('version', { ascending: false });
  if (error) throw error;
  return latestPublishedRows(data ?? []).map((row) => ({
    id: row.id, documentType: row.document_type as LegalDocument['documentType'],
    version: row.version, title: row.title, content: row.content, locale: row.locale,
    effectiveAt: row.effective_at, publishedAt: row.published_at,
  }));
}

export async function listMyAcceptances(userId: string): Promise<LegalAcceptance[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c.from('user_legal_acceptances').select('document_id,accepted_at').eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map((row) => ({ documentId: row.document_id, acceptedAt: row.accepted_at }));
}

export async function acceptLegalDocuments(userId: string, documentIds: readonly string[]): Promise<void> {
  const c = client();
  if (!c || documentIds.length === 0) return;
  const { error } = await c.from('user_legal_acceptances').upsert(
    documentIds.map((documentId) => ({ user_id: userId, document_id: documentId })),
    { onConflict: 'user_id,document_id', ignoreDuplicates: true },
  );
  if (error) throw error;
}

const PENDING_KEY = 'beun.pending.legal.acceptance.v1';

export async function markPendingLegalAcceptance(documentIds: readonly string[]): Promise<void> {
  if (documentIds.length === 0) return;
  const value = JSON.stringify({ documentIds, createdAt: new Date().toISOString() });
  try {
    const { Platform } = await import('react-native');
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(PENDING_KEY, value);
      return;
    }
    const SecureStore = await import('expo-secure-store');
    await SecureStore.setItemAsync(PENDING_KEY, value);
  } catch {
    // Best-effort; the consent gate still requires explicit acceptance.
  }
}

export async function consumePendingLegalAcceptance(): Promise<string[]> {
  try {
    const { Platform } = await import('react-native');
    let raw: string | null = null;
    if (Platform.OS === 'web') {
      raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(PENDING_KEY);
      if (typeof localStorage !== 'undefined') localStorage.removeItem(PENDING_KEY);
    } else {
      const SecureStore = await import('expo-secure-store');
      raw = await SecureStore.getItemAsync(PENDING_KEY);
      await SecureStore.deleteItemAsync(PENDING_KEY);
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { documentIds?: unknown };
    return Array.isArray(parsed.documentIds)
      ? parsed.documentIds.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}
