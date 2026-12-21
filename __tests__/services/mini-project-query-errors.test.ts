import { SupabaseMiniProjectRepository } from '@/features/learning/data/supabaseStudentExtras';

function clientFor(errorTable: string | null) {
  const rows: Record<string, unknown[]> = {
    courses: [{ id: 'course-1', slug: 'python' }],
    mini_projects: [{
      id: 'proj-1', course_id: 'course-1', slug: 'proj-1', title: 'Project 1',
      description: 'Desc', level: 'beginner', estimated_minutes: 30, published: true,
    }],
    mini_project_progress: [{
      project_id: 'proj-1', profile_id: 'user-1', checked_indexes_json: [0], completed: false,
    }],
  };
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } }, error: null }) },
    from(table: string) {
      const error = errorTable === table ? { message: 'query failed', code: '42501' } : null;
      const tableRows = error ? null : (rows[table] ?? []);
      const result = { data: tableRows, error };
      const singleResult = { data: error ? null : ((rows[table] ?? [])[0] ?? null), error };
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        maybeSingle: () => Promise.resolve(singleResult),
        then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
      };
      return query;
    },
  };
}

describe('SupabaseMiniProjectRepository query error propagation', () => {
  it.each(['courses', 'mini_projects', 'mini_project_progress'])(
    'listForCourse returns an error rather than fake empty [] when %s fails',
    async (table) => {
      const repo = new SupabaseMiniProjectRepository({ client: clientFor(table) as never });
      const res = await repo.listForCourse('python');
      expect(res.ok).toBe(false);
    },
  );

  it.each(['mini_project_progress', 'mini_projects'])(
    'listMine returns an error rather than fake empty [] when %s fails',
    async (table) => {
      const repo = new SupabaseMiniProjectRepository({ client: clientFor(table) as never });
      const res = await repo.listMine();
      expect(res.ok).toBe(false);
    },
  );

  it('get returns an error when mini_project_progress fails', async () => {
    const repo = new SupabaseMiniProjectRepository({ client: clientFor('mini_project_progress') as never });
    const res = await repo.get('proj-1');
    expect(res.ok).toBe(false);
  });

  it('succeeds honestly when queries return empty rows with no error', async () => {
    const emptyClient = {
      auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } }, error: null }) },
      from() {
        const result = { data: [], error: null };
        const query = {
          select: () => query,
          eq: () => query,
          in: () => query,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
        };
        return query;
      },
    };
    const repo = new SupabaseMiniProjectRepository({ client: emptyClient as never });
    expect(await repo.listForCourse('python')).toEqual({ ok: true, data: [] });
    expect(await repo.listMine()).toEqual({ ok: true, data: [] });
  });
});
