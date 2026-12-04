import type { SupabaseClient } from '@supabase/supabase-js';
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

function client(): SupabaseClient | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient) : null;
}

export async function getLessonNote(userId: string, lessonId: string): Promise<LessonNote | null> {
  const c = client();
  if (!c) return null;
  const { data, error } = await c
    .from('learning_notes')
    .select('id,body,revision,updated_at')
    .eq('profile_id', userId)
    .eq('lesson_id', lessonId)
    .is('deleted_at', null)
    .order('updated_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  const row = (data as NoteRow[] | null)?.[0];
  return row ? { id: row.id, body: row.body, revision: row.revision, updatedAt: row.updated_at } : null;
}

export async function saveLessonNote(input: {
  userId: string; courseId: string; lessonId: string; body: string; existing?: LessonNote | null;
}): Promise<LessonNote> {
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
    if (error) throw error;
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
  if (error) throw error;
  const row = data as NoteRow;
  return { id: row.id, body: row.body, revision: row.revision, updatedAt: row.updated_at };
}

export async function deleteLessonNote(userId: string, noteId: string): Promise<void> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { error } = await c
    .from('learning_notes')
    .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', noteId)
    .eq('profile_id', userId);
  if (error) throw error;
}
