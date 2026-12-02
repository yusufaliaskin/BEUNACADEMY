import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { SupabaseQuizHistoryRepository } from '@/features/assessment/data/supabaseQuizHistoryRepository';

function chain(result: { data: unknown; error: unknown }) {
  const q: Record<string, unknown> = {};
  const self = () => q;
  q.select = self; q.eq = self; q.order = self; q.limit = self;
  (q as { then: unknown }).then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return q;
}

describe('SupabaseQuizHistoryRepository', () => {
  it('maps shared quiz_attempts to QuizHistoryItem using client attempt id', async () => {
    const client = {
      from: (table: string) => {
        if (table === 'quiz_attempts') return chain({ data: [{ id: 'srv-1', client_attempt_id: 'cli-1', quiz_id: 'quiz-1', quiz_version: 2, percent: 80, passed: true, status: 'completed', completed_at: '2026-12-02T10:00:00Z' }], error: null });
        if (table === 'quizzes') return chain({ data: [{ id: 'quiz-1', title: 'Modül 1', course_id: 'course-1', lesson_id: 'lesson-1', quiz_version: 2 }], error: null });
        if (table === 'courses') return chain({ data: [{ id: 'course-1', title: 'Python' }], error: null });
        return chain({ data: [], error: null });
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
  });

  it('returns an empty list honestly when there are no attempts', async () => {
    const client = { from: () => chain({ data: [], error: null }) } as unknown as SupabaseClient<Database>;
    const repo = new SupabaseQuizHistoryRepository({ client });
    const res = await repo.list();
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data).toHaveLength(0);
  });
});
