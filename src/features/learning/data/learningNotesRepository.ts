import { randomUUID } from 'expo-crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '@/contracts/errors';
import { defaultAccountScopeManager, type AccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';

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

function mapNoteMutationError(error: unknown): AppError {
  const candidate = error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  if (code === 'PGRST202' || code === '42883' || (/api_(save|delete)_learning_note_v2/i.test(message) && /does not exist|could not find/i.test(message))) {
    return new AppError({
      code: 'PENDING',
      messageKey: 'learning.notesServicePending',
      safeMessage: 'Not kaydetme servisi sunucuda henüz etkin değil.',
      retryable: true,
      causeCode: 'NOTES_RPC_UNAVAILABLE',
    });
  }
  if (code === '40001' || /stale_note_revision/i.test(message)) {
    return new AppError({
      code: 'CONFLICT',
      messageKey: 'learning.noteStaleRevision',
      safeMessage: 'Not başka bir cihazda güncellendi. Lütfen yenileyip tekrar deneyin.',
      retryable: false,
      causeCode: '40001',
    });
  }
  if (code === '55P03') {
    return new AppError({
      code: 'CONFLICT',
      messageKey: 'learning.noteLockBusy',
      safeMessage: 'Not şu anda güncelleniyor. Lütfen tekrar deneyin.',
      retryable: true,
      causeCode: '55P03',
    });
  }
  return mapSupabaseError(error);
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
  userId: string;
  courseId: string;
  lessonId: string;
  body: string;
  existing?: LessonNote | null;
  operationId?: string;
}, scope = defaultAccountScopeManager): Promise<LessonNote> {
  const signal = accountSignal(scope, input.userId);
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const operationId = input.operationId?.trim() || randomUUID();
  const { data, error } = await c.rpc('api_save_learning_note_v2', {
    p_lesson_id: input.lessonId,
    p_body: input.body,
    p_expected_revision: input.existing?.revision ?? null,
    p_operation_id: operationId,
    p_course_id: input.courseId,
  });
  assertActive(signal);
  if (error) throw mapNoteMutationError(error);
  noteLookups.get(signal)?.delete(input.lessonId);
  const row = data as NoteRow;
  return { id: row.id, body: row.body, revision: row.revision, updatedAt: row.updated_at };
}

export interface DeleteLessonNoteInput {
  readonly userId: string;
  readonly lessonId: string;
  readonly expectedRevision: number;
  readonly operationId?: string;
}

export async function deleteLessonNote(
  input: DeleteLessonNoteInput,
  scope?: AccountScopeManager,
): Promise<void>;
export async function deleteLessonNote(
  userId: string,
  noteId: string,
  scope?: AccountScopeManager,
): Promise<void>;
export async function deleteLessonNote(
  userIdOrInput: string | DeleteLessonNoteInput,
  noteIdOrScope?: string | AccountScopeManager,
  maybeScope?: AccountScopeManager,
): Promise<void> {
  const isStructured = typeof userIdOrInput === 'object';
  const userId = isStructured ? userIdOrInput.userId : userIdOrInput;
  const scope = (isStructured ? (noteIdOrScope as AccountScopeManager | undefined) : maybeScope) ?? defaultAccountScopeManager;
  const signal = accountSignal(scope, userId);
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');

  let lessonId: string;
  let expectedRevision: number;
  let operationId: string;

  if (isStructured) {
    lessonId = userIdOrInput.lessonId;
    expectedRevision = userIdOrInput.expectedRevision;
    operationId = userIdOrInput.operationId?.trim() || randomUUID();
  } else {
    const noteId = String(noteIdOrScope ?? '');
    const { data: metaRows, error: metaError } = await c
      .from('learning_notes')
      .select('lesson_id,revision')
      .eq('id', noteId)
      .eq('profile_id', userId)
      .is('deleted_at', null)
      .abortSignal(signal)
      .limit(1);
    assertActive(signal);
    if (metaError) throw mapNoteMutationError(metaError);
    const meta = (metaRows as { lesson_id: string; revision: number }[] | null)?.[0];
    if (!meta) {
      throw new AppError({
        code: 'NOT_FOUND',
        messageKey: 'learning.noteNotFound',
        safeMessage: 'Silinecek not bulunamadı.',
        retryable: false,
      });
    }
    lessonId = meta.lesson_id;
    expectedRevision = meta.revision;
    operationId = randomUUID();
  }

  const { error } = await c.rpc('api_delete_learning_note_v2', {
    p_lesson_id: lessonId,
    p_expected_revision: expectedRevision,
    p_operation_id: operationId,
  });
  assertActive(signal);
  if (error) throw mapNoteMutationError(error);
  noteLookups.get(signal)?.clear();
}
