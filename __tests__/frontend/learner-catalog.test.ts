import { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';

function clientWithRows(userId: string, rows: Record<string, unknown>[], tables: Record<string, Record<string, unknown>[]> = {}) {
  const calls: [string, string, unknown[]][] = [];
  const client = {
    auth: { getSession: jest.fn().mockResolvedValue({ data: { session: { user: { id: userId } } }, error: null }) },
    from: jest.fn((table: string) => {
      const query: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'not', 'is', 'order', 'range', 'in']) {
        query[method] = (...args: unknown[]) => { calls.push([table, method, args]); return query; };
      }
      query.then = (resolve: (value: unknown) => void) => resolve({ data: tables[table] ?? (table === 'course_progress' ? rows : []), error: null });
      return query;
    }),
  };
  return { client, calls };
}

it('rejects a requested account that does not match the authenticated user before querying', async () => {
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const { client } = clientWithRows('user-b', []);
  const repo = new SupabaseCatalogRepository({ client: client as never, accountScope: scope });
  const result = await repo.listLearnerCourses('user-a', 0, false);
  expect(result.ok).toBe(false);
  expect(client.from).not.toHaveBeenCalled();
});

it('only returns resume entries whose lesson module belongs to the same visible course', async () => {
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const progress = { id: 'p1', profile_id: 'user-a', course_id: 'c1', completed_at: null };
  const { client } = clientWithRows('user-a', [progress], {
    lesson_progress: [{ id: 'lp', course_id: 'c1', lesson_id: 'l1' }],
    courses: [{ id: 'c1', title: 'Gerçek kurs', skills_json: [], published: true }],
    lessons: [{ id: 'l1', title: 'Ders', module_id: 'm1' }],
    course_modules: [{ id: 'm1', course_id: 'different-course' }],
  });
  const repo = new SupabaseCatalogRepository({ client: client as never, accountScope: scope });
  const result = await repo.listLearnerCourses('user-a', 0, false, true);
  expect(result.ok && result.data.items).toEqual([]);
});

it('bounds pages, scopes progress by authenticated account and uses a deterministic order', async () => {
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const rows = Array.from({ length: 21 }, (_, index) => ({ id: String(index), profile_id: 'user-a', course_id: `c${index}`, last_lesson_id: null }));
  const { client, calls } = clientWithRows('user-a', rows);
  const repo = new SupabaseCatalogRepository({ client: client as never, accountScope: scope });
  const result = await repo.listLearnerCourses('user-a', 20, false);
  expect(result.ok && result.data.nextCursor).toBe('40');
  expect(calls).toContainEqual(['course_progress', 'eq', ['profile_id', 'user-a']]);
  expect(calls).toContainEqual(['course_progress', 'range', [20, 40]]);
  expect(calls).toContainEqual(['course_progress', 'order', ['id', { ascending: true }]]);
});

it('orders the continue search by actual in-progress lesson updates', async () => {
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const { client, calls } = clientWithRows('user-a', []);
  const repo = new SupabaseCatalogRepository({ client: client as never, accountScope: scope });
  await repo.listLearnerCourses('user-a', 0, false, true);
  expect(calls).toContainEqual(['lesson_progress', 'eq', ['profile_id', 'user-a']]);
  expect(calls).toContainEqual(['lesson_progress', 'eq', ['status', 'in_progress']]);
  expect(calls).toContainEqual(['lesson_progress', 'order', ['updated_at', { ascending: false }]]);
  expect(calls).toContainEqual(['lesson_progress', 'range', [0, 20]]);
});
