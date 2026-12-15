/* eslint-disable import/first */
const mockHolder: { result: unknown } = { result: null };

jest.mock('@/services/supabase/client', () => ({
  getSupabaseClient: () => mockHolder.result,
}));

import { getLearningStats } from '@/features/learning/data/learningInsightsRepository';

type Reply = { data: unknown; count?: number | null; error: unknown };
const okRows = (data: unknown[]): Reply => ({ data, error: null });
const okCount = (count: number): Reply => ({ data: null, count, error: null });
const failed: Reply = { data: null, count: null, error: { code: '57014', message: 'canceling statement: internal_table' } };

function install(replies: Partial<Record<string, Reply>>) {
  const defaults: Record<string, Reply> = {
    enrollments: okCount(2),
    course_progress: okRows([{ percent: 100, completed_at: 'x' }, { percent: 50, completed_at: null }]),
    lesson_progress: okRows([{ status: 'completed' }, { status: 'in_progress' }]),
    quiz_attempts: okCount(3),
    final_attempts: okCount(1),
  };
  mockHolder.result = {
    ok: true,
    data: {
      from: (table: string) => ({
        select: () => ({ eq: async () => replies[table] ?? defaults[table] }),
      }),
    },
  };
}

test('returns real counts when every query succeeds', async () => {
  install({});
  await expect(getLearningStats('u1')).resolves.toMatchObject({
    enrolledCourses: 2, quizAttempts: 3, finalAttempts: 1, completedCourses: 1, averagePercent: 75,
  });
});

test.each(['enrollments', 'course_progress', 'lesson_progress', 'quiz_attempts', 'final_attempts'])(
  'A02-NEW-05: a failed %s query rejects instead of reporting zero',
  async (table) => {
    install({ [table]: failed });
    const error = await getLearningStats('u1').catch((e: unknown) => e);
    expect(error).toMatchObject({ name: 'AppError', messageKey: 'learning.statsUnavailable', details: { table } });
    expect(JSON.stringify(error)).not.toContain('internal_table');
  },
);

test('A02-NEW-05: a missing client rejects instead of returning all zeros', async () => {
  mockHolder.result = { ok: false, error: new Error('none') };
  await expect(getLearningStats('u1')).rejects.toMatchObject({ name: 'AppError', messageKey: 'learning.statsUnavailable' });
});
