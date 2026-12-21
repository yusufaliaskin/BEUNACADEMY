import type { SupabaseClient } from '@supabase/supabase-js';
import { ok, type Result } from '@/contracts/errors';
import type { Database } from '@/data/supabase/database.types';
import { accountAbortedResult, AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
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
  in(column: string, values: readonly unknown[]): LooseQuery;
  order(column: string, options?: { ascending?: boolean }): LooseQuery;
  limit(count: number): LooseQuery;
  abortSignal(signal: AbortSignal): LooseQuery;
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
    const { epoch, signal } = this.accountScope.captureRequestContext();
    try {
      const { data, error } = await loose(client, 'quiz_attempts').select('*')
        .eq('status', 'completed').order('completed_at', { ascending: false }).limit(100)
        .abortSignal(signal);
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) return { ok: false, error: mapSupabaseError(error) };

      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      if (rows.length === 0) return ok([]);

      const quizIds = [...new Set(rows.map((row) => String(row.quiz_id)))];
      const quizById = new Map<string, Record<string, unknown>>();
      if (quizIds.length > 0) {
        const quizzesRes = await loose(client, 'quizzes')
          .select('id, title, course_id, lesson_id, quiz_version')
          .in('id', quizIds)
          .abortSignal(signal);
        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (quizzesRes.error) return { ok: false, error: mapSupabaseError(quizzesRes.error) };
        for (const quiz of Array.isArray(quizzesRes.data) ? quizzesRes.data as Record<string, unknown>[] : []) {
          quizById.set(String(quiz.id), quiz);
        }
      }
      const courseIds = [...new Set(quizIds
        .map((id) => quizById.get(id)?.course_id)
        .filter((value): value is string => typeof value === 'string'))];
      const courseTitle = new Map<string, string>();
      if (courseIds.length > 0) {
        const coursesRes = await loose(client, 'courses')
          .select('id, title')
          .in('id', courseIds)
          .abortSignal(signal);
        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (coursesRes.error) return { ok: false, error: mapSupabaseError(coursesRes.error) };
        for (const course of Array.isArray(coursesRes.data) ? coursesRes.data as Record<string, unknown>[] : []) {
          courseTitle.set(String(course.id), String(course.title ?? ''));
        }
      }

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
