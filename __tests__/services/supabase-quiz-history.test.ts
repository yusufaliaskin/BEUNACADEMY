import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { SupabaseQuizHistoryRepository } from '@/features/assessment/data/supabaseQuizHistoryRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';

function chain(
  result: { data: unknown; error: unknown },
  hooks: { onIn?: (col: string, vals: unknown[]) => void; onAbortSignal?: (sig: AbortSignal) => void } = {},
) {
  const q: Record<string, unknown> = {};
  const self = () => q;
  q.select = self;
  q.eq = self;
  q.order = self;
  q.limit = self;
  q.in = (col: string, vals: unknown[]) => {
    hooks.onIn?.(col, vals);
    return q;
  };
  q.abortSignal = (sig: AbortSignal) => {
    hooks.onAbortSignal?.(sig);
    return q;
  };
  (q as { then: unknown }).then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return q;
}

describe('SupabaseQuizHistoryRepository', () => {
  it('maps shared quiz_attempts to QuizHistoryItem using client attempt id', async () => {
    const inCalls: { table: string; col: string; vals: unknown[] }[] = [];
    const client = {
      from: (table: string) => {
        const hooks = { onIn: (col: string, vals: unknown[]) => inCalls.push({ table, col, vals }) };
        if (table === 'quiz_attempts') return chain({ data: [{ id: 'srv-1', client_attempt_id: 'cli-1', quiz_id: 'quiz-1', quiz_version: 2, percent: 80, passed: true, status: 'completed', completed_at: '2026-12-02T10:00:00Z' }], error: null }, hooks);
        if (table === 'quizzes') return chain({ data: [{ id: 'quiz-1', title: 'Modül 1', course_id: 'course-1', lesson_id: 'lesson-1', quiz_version: 2 }], error: null }, hooks);
        if (table === 'courses') return chain({ data: [{ id: 'course-1', title: 'Python' }], error: null }, hooks);
        return chain({ data: [], error: null }, hooks);
      },
    } as unknown as SupabaseClient<Database>;

    const repo = new SupabaseQuizHistoryRepository({ client });
    const res = await repo.list();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toHaveLength(1);
      expect(res.data[0]).toMatchObject({
        attemptId: 'cli-1',
        quizId: 'quiz-1',
        quizVersion: 2,
        quizTitle: 'Modül 1',
        courseTitle: 'Python',
        percent: 80,
        passed: true,
      });
    }
    expect(inCalls).toEqual([
      { table: 'quizzes', col: 'id', vals: ['quiz-1'] },
      { table: 'courses', col: 'id', vals: ['course-1'] },
    ]);
  });

  it('returns an empty list honestly when there are no attempts', async () => {
    const client = { from: () => chain({ data: [], error: null }) } as unknown as SupabaseClient<Database>;
    const repo = new SupabaseQuizHistoryRepository({ client });
    const res = await repo.list();
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data).toHaveLength(0);
  });

  it('propagates quizzes and courses query errors instead of swallowing them', async () => {
    const quizErrClient = {
      from: (table: string) => {
        if (table === 'quiz_attempts') return chain({ data: [{ id: 'srv-1', client_attempt_id: 'cli-1', quiz_id: 'quiz-1', percent: 80, passed: true, status: 'completed' }], error: null });
        if (table === 'quizzes') return chain({ data: null, error: { code: '42501', message: 'denied' } });
        return chain({ data: [], error: null });
      },
    } as unknown as SupabaseClient<Database>;
    const quizRes = await new SupabaseQuizHistoryRepository({ client: quizErrClient }).list();
    expect(quizRes.ok).toBe(false);
    if (!quizRes.ok) expect(quizRes.error.code).toBe('FORBIDDEN');

    const courseErrClient = {
      from: (table: string) => {
        if (table === 'quiz_attempts') return chain({ data: [{ id: 'srv-1', client_attempt_id: 'cli-1', quiz_id: 'quiz-1', percent: 80, passed: true, status: 'completed' }], error: null });
        if (table === 'quizzes') return chain({ data: [{ id: 'quiz-1', title: 'Modül 1', course_id: 'course-1', lesson_id: 'lesson-1', quiz_version: 1 }], error: null });
        if (table === 'courses') return chain({ data: null, error: { code: '42501', message: 'denied' } });
        return chain({ data: [], error: null });
      },
    } as unknown as SupabaseClient<Database>;
    const courseRes = await new SupabaseQuizHistoryRepository({ client: courseErrClient }).list();
    expect(courseRes.ok).toBe(false);
    if (!courseRes.ok) expect(courseRes.error.code).toBe('FORBIDDEN');
  });

  it('aborts and rejects stale results when the active account changes mid-request', async () => {
    const scope = new AccountScopeManager();
    scope.transitionAccount('account-1');
    const client = {
      from: (table: string) => {
        if (table === 'quiz_attempts') {
          const q = chain({ data: [{ id: 'srv-1', client_attempt_id: 'cli-1', quiz_id: 'quiz-1', percent: 80, passed: true, status: 'completed' }], error: null });
          (q as { then: unknown }).then = (resolve: (v: unknown) => unknown) => {
            scope.transitionAccount('account-2');
            return Promise.resolve({ data: [{ id: 'srv-1', client_attempt_id: 'cli-1', quiz_id: 'quiz-1', percent: 80, passed: true, status: 'completed' }], error: null }).then(resolve);
          };
          return q;
        }
        return chain({ data: [], error: null });
      },
    } as unknown as SupabaseClient<Database>;

    const res = await new SupabaseQuizHistoryRepository({ client, accountScope: scope }).list();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.causeCode).toBe('ABORT_ERR');
  });
});
