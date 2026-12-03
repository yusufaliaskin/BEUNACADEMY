import type { SupabaseClient } from '@supabase/supabase-js';
import { ok, type Result } from '@/contracts/errors';
import type { Database } from '@/data/supabase/database.types';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';

export interface QuizHistoryItem {
  readonly attemptId: string;
  readonly quizId: string;
  readonly quizVersion: number;
  readonly quizTitle: string;
  readonly courseId: string;
  readonly courseTitle: string;
  readonly lessonId: string;
  readonly percent: number;
  readonly passed: boolean;
  readonly submittedAt: string;
}

export interface QuizHistoryListPort {
  list(): Promise<Result<readonly QuizHistoryItem[]>>;
}

interface LooseQuery extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns: string): LooseQuery;
  eq(column: string, value: unknown): LooseQuery;
  order(column: string, options?: { ascending?: boolean }): LooseQuery;
  limit(count: number): LooseQuery;
}

function loose(client: SupabaseClient<Database>, table: string): LooseQuery {
  return (client as unknown as { from(t: string): LooseQuery }).from(table);
}

/**
 * Quiz history over the shared schema (RLS: own attempts only).
 * `attemptId` is the client attempt id so the detail screen can replay the receipt.
 */
export class SupabaseQuizHistoryRepository implements QuizHistoryListPort {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;

  constructor(options: { readonly client?: SupabaseClient<Database>; readonly accountScope?: AccountScopeManager } = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
  }

  async list(): Promise<Result<readonly QuizHistoryItem[]>> {
    const clientRes = this.injectedClient ? ok(this.injectedClient) : getSupabaseClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    try {
      const { data, error } = await loose(client, 'quiz_attempts').select('*')
        .eq('status', 'completed').order('completed_at', { ascending: false }).limit(100);
      if (error) return { ok: false, error: mapSupabaseError(error) };

      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      if (rows.length === 0) return ok([]);

      const quizIds = [...new Set(rows.map((row) => String(row.quiz_id)))];
      const quizzes = (await loose(client, 'quizzes').select('id, title, course_id, lesson_id, quiz_version').limit(200)).data;
      const quizById = new Map<string, Record<string, unknown>>();
      for (const quiz of Array.isArray(quizzes) ? quizzes as Record<string, unknown>[] : []) {
        quizById.set(String(quiz.id), quiz);
      }
      const courseIds = [...new Set(quizIds
        .map((id) => quizById.get(id)?.course_id)
        .filter((value): value is string => typeof value === 'string'))];
      const courses = (await loose(client, 'courses').select('id, title').limit(200)).data;
      const courseTitle = new Map<string, string>();
      for (const course of Array.isArray(courses) ? courses as Record<string, unknown>[] : []) {
        courseTitle.set(String(course.id), String(course.title ?? ''));
      }
      void courseIds;

      return ok(rows.map((row) => {
        const quiz = quizById.get(String(row.quiz_id)) ?? {};
        return {
          attemptId: String(row.client_attempt_id ?? row.id),
          quizId: String(row.quiz_id),
          quizVersion: Number(row.quiz_version ?? quiz.quiz_version ?? 1),
          quizTitle: String(quiz.title ?? row.quiz_id),
          courseId: String(quiz.course_id ?? ''),
          courseTitle: courseTitle.get(String(quiz.course_id ?? '')) ?? '',
          lessonId: typeof quiz.lesson_id === 'string' ? quiz.lesson_id : '',
          percent: Number(row.percent ?? 0),
          passed: row.passed === true,
          submittedAt: String(row.completed_at ?? row.started_at ?? ''),
        };
      }));
    } catch (error) {
      return { ok: false, error: mapSupabaseError(error) };
    }
  }
}
