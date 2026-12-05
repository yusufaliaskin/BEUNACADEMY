import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { getSupabaseClient } from '@/services/supabase/client';

export interface StudentNote {
  readonly id: string;
  readonly lessonId: string;
  readonly courseId: string;
  readonly lessonTitle: string | null;
  readonly body: string;
  readonly updatedAt: string;
}

export interface StudentHighlight {
  readonly id: string;
  readonly lessonId: string;
  readonly lessonTitle: string | null;
  readonly snippet: string;
  readonly createdAt: string;
}

function client(): SupabaseClient<Database> | null {
  const result = getSupabaseClient();
  return result.ok ? result.data : null;
}

async function lessonTitles(c: SupabaseClient<Database>, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data } = await (c as unknown as {
    from(table: string): { select(columns: string): { in(column: string, values: readonly string[]): PromiseLike<{ data: unknown }> } };
  }).from('lessons').select('id,title').in('id', [...new Set(ids)]);
  return new Map(((Array.isArray(data) ? data : []) as { id: string; title: string }[]).map((row) => [row.id, row.title]));
}

export async function listStudentNotes(): Promise<readonly StudentNote[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await (c as unknown as {
    from(table: string): {
      select(columns: string): {
        is(column: string, value: null): {
          order(column: string, options: { ascending: boolean }): PromiseLike<{ data: unknown; error: unknown }>;
        };
      };
    };
  }).from('learning_notes').select('id,lesson_id,course_id,body,updated_at').is('deleted_at', null).order('updated_at', { ascending: false });
  if (error) throw error;
  const rows = (Array.isArray(data) ? data : []) as {
    id: string; lesson_id: string; course_id: string; body: string; updated_at: string;
  }[];
  const titles = await lessonTitles(c, rows.map((row) => row.lesson_id));
  return rows.map((row) => ({
    id: row.id,
    lessonId: row.lesson_id,
    courseId: row.course_id,
    lessonTitle: titles.get(row.lesson_id) ?? null,
    body: row.body,
    updatedAt: row.updated_at,
  }));
}

export async function listStudentHighlights(): Promise<readonly StudentHighlight[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await (c as unknown as {
    from(table: string): {
      select(columns: string): {
        order(column: string, options: { ascending: boolean }): PromiseLike<{ data: unknown; error: unknown }>;
      };
    };
  }).from('lesson_highlights').select('id,lesson_id,snippet,created_at').order('created_at', { ascending: false });
  if (error) throw error;
  const rows = (Array.isArray(data) ? data : []) as {
    id: string; lesson_id: string; snippet: string; created_at: string;
  }[];
  const titles = await lessonTitles(c, rows.map((row) => row.lesson_id));
  return rows.map((row) => ({
    id: row.id,
    lessonId: row.lesson_id,
    lessonTitle: titles.get(row.lesson_id) ?? null,
    snippet: row.snippet,
    createdAt: row.created_at,
  }));
}
