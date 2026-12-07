import type { SupabaseClient } from '@supabase/supabase-js';
import { defaultAccountScopeManager, type AccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';

export interface LessonNote {
  readonly id: string;
  readonly body: string;
  readonly revision: number;
  readonly updatedAt: string;
}

interface NoteRow {
  id: string; body: string; revision: number; updated_at: string;
}

interface NoteLookup {
  readonly result: Promise<LessonNote | null>;
  expiresAt: number;
}

const NOTE_TTL_MS = 10_000;
const NOTE_CACHE_LIMIT = 32;
// Each account epoch has its own signal, including across sign-ins to the same account.
const noteLookups = new WeakMap<AbortSignal, Map<string, NoteLookup>>();

function accountSignal(scope: AccountScopeManager, userId: string): AbortSignal {
  if (scope.getAccountId() !== userId) throw new Error('ACCOUNT_CHANGED');
  return scope.getAbortSignal();
}

function assertActive(signal: AbortSignal): void {
  if (signal.aborted) throw new Error('ACCOUNT_CHANGED');
}

function client(): SupabaseClient | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient) : null;
}

async function fetchLessonNote(c: SupabaseClient, userId: string, lessonId: string, signal: AbortSignal): Promise<LessonNote | null> {
  const { data, error } = await c
    .from('learning_notes')
    .select('id,body,revision,updated_at')
    .eq('profile_id', userId)
    .eq('lesson_id', lessonId)
    .is('deleted_at', null)
    .order('updated_at', { ascending: false })
    .abortSignal(signal)
    .limit(1);
  if (error) throw error;
  const row = (data as NoteRow[] | null)?.[0];
  return row ? { id: row.id, body: row.body, revision: row.revision, updatedAt: row.updated_at } : null;
}

export async function getLessonNote(
  userId: string,
  lessonId: string,
  scope = defaultAccountScopeManager,
): Promise<LessonNote | null> {
  const signal = accountSignal(scope, userId);
  const c = client();
  if (!c) return null;

  let lookups = noteLookups.get(signal);
  if (!lookups) {
    lookups = new Map();
    noteLookups.set(signal, lookups);
    signal.addEventListener('abort', () => noteLookups.delete(signal), { once: true });
  }

  let lookup = lookups.get(lessonId);
  if (!lookup || lookup.expiresAt <= Date.now()) {
    lookups.delete(lessonId);
    if (lookups.size >= NOTE_CACHE_LIMIT) {
      const oldest = lookups.keys().next().value;
      if (oldest !== undefined) lookups.delete(oldest);
    }
    const pending: NoteLookup = {
      expiresAt: Infinity,
      result: fetchLessonNote(c, userId, lessonId, signal),
    };
    lookup = pending;
    lookups.set(lessonId, pending);
  }

  try {
    const result = await lookup.result;
    assertActive(signal);
    if (lookup.expiresAt === Infinity) lookup.expiresAt = Date.now() + NOTE_TTL_MS;
    return result;
  } catch (error) {
    if (lookups.get(lessonId) === lookup) lookups.delete(lessonId);
    assertActive(signal);
    throw error;
  }
}

export async function saveLessonNote(input: {
  userId: string; courseId: string; lessonId: string; body: string; existing?: LessonNote | null;
}, scope = defaultAccountScopeManager): Promise<LessonNote> {
  const signal = accountSignal(scope, input.userId);
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  if (input.existing) {
    const { data, error } = await c
      .from('learning_notes')
      .update({ body: input.body, revision: input.existing.revision + 1, updated_at: new Date().toISOString() })
      .eq('id', input.existing.id)
      .eq('profile_id', input.userId)
      .select('id,body,revision,updated_at')
      .single();
    assertActive(signal);
    if (error) throw error;
    noteLookups.get(signal)?.delete(input.lessonId);
    const row = data as NoteRow;
    return { id: row.id, body: row.body, revision: row.revision, updatedAt: row.updated_at };
  }
  const { data, error } = await c
    .from('learning_notes')
    .insert({
      profile_id: input.userId,
      course_id: input.courseId,
      lesson_id: input.lessonId,
      body: input.body,
    })
    .select('id,body,revision,updated_at')
    .single();
  assertActive(signal);
  if (error) throw error;
  noteLookups.get(signal)?.delete(input.lessonId);
  const row = data as NoteRow;
  return { id: row.id, body: row.body, revision: row.revision, updatedAt: row.updated_at };
}

export async function deleteLessonNote(userId: string, noteId: string, scope = defaultAccountScopeManager): Promise<void> {
  const signal = accountSignal(scope, userId);
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { error } = await c
    .from('learning_notes')
    .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', noteId)
    .eq('profile_id', userId);
  assertActive(signal);
  if (error) throw error;
  noteLookups.get(signal)?.clear();
}
