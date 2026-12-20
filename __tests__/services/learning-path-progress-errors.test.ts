import { SupabaseLearningPathsRepository } from '@/features/learning/data/supabaseStudentExtras';

function clientWithProgress(errorTable: string | null) {
  const rows: Record<string, unknown[]> = {
    learning_paths: [{ id: 'path-1', slug: 'path', title: 'Path' }],
    learning_path_courses: [{ path_id: 'path-1', course_id: 'course-1' }],
    courses: [{ id: 'course-1' }], course_modules: [], enrollments: [],
    course_progress: [], lesson_progress: [],
  };
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } }, error: null }) },
    from(table: string) {
      const result = { data: errorTable === table ? null : (rows[table] ?? []),
        error: errorTable === table ? { message: 'query failed', code: 'PGRST000' } : null };
      const query = { select: () => query, eq: () => query, in: () => query, order: () => query,
        then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve) };
      return query;
    },
  };
}

describe('learning path progress query failures', () => {
  it.each(['learning_paths', 'learning_path_courses', 'courses', 'course_modules', 'enrollments', 'course_progress', 'lesson_progress'])('returns an error rather than fake zero when %s fails', async (table) => {
    const repo = new SupabaseLearningPathsRepository({ client: clientWithProgress(table) as never });
    expect((await repo.get('path')).ok).toBe(false);
  });

  it('retains zero for successfully loaded empty progress', async () => {
    const repo = new SupabaseLearningPathsRepository({ client: clientWithProgress(null) as never });
    const result = await repo.get('path');
    expect(result.ok && result.data.percent).toBe(0);
  });
});
