import { mapLessonBlockRow, SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';

type Tables = Record<string, Record<string, unknown>[]>;

function clientWithTables(userId: string | null, tables: Tables) {
  const calls: [string, string, unknown[]][] = [];
  const client = {
    auth: {
      getSession: jest.fn().mockResolvedValue({
        data: { session: userId ? { user: { id: userId } } : null },
        error: null,
      }),
    },
    from: jest.fn((table: string) => {
      const query: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'not', 'is', 'order', 'range', 'in']) {
        query[method] = (...args: unknown[]) => { calls.push([table, method, args]); return query; };
      }
      query.then = (resolve: (value: unknown) => void) => resolve({ data: tables[table] ?? [], error: null });
      return query;
    }),
  };
  return { client, calls };
}

const courseRow = (id: string, title = `Kurs ${id}`) => ({
  id, slug: id, title, subtitle: null, description: null, cover_key: null,
  difficulty: 'beginner', language: 'tr', estimated_minutes: 60,
  skills_json: [], published: true, content_version: 1,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
});

it('maps every supported lesson block payload instead of falling back to unknown', () => {
  const block = (type: string, payload: Record<string, unknown>) => mapLessonBlockRow({
    id: `b-${type}`, lesson_id: 'l1', position: 1, type, payload_json: payload,
  } as never);
  expect(block('summary', { points: ['a', 'b'] })).toMatchObject({ type: 'summary', points: ['a', 'b'] });
  expect(block('table', { headers: ['A'], rows: [['1']], caption: null })).toMatchObject({ type: 'table', headers: ['A'], rows: [['1']] });
  expect(block('warning', { title: 'Dikkat', text: 'Metin' })).toMatchObject({ type: 'warning', title: 'Dikkat', text: 'Metin' });
  expect(block('key_concept', { text: 'Kavram' })).toMatchObject({ type: 'key_concept', text: 'Kavram' });
});

it('rejects a requested account that does not match the authenticated user before querying', async () => {
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const { client } = clientWithTables('user-b', {});
  const repo = new SupabaseCatalogRepository({ client: client as never, accountScope: scope });
  const result = await repo.listLearnerCourses('user-a', 0, false);
  expect(result.ok).toBe(false);
  expect(client.from).not.toHaveBeenCalled();
});

it('shows a freshly enrolled course at 0% with the first curriculum lesson', async () => {
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const { client } = clientWithTables('user-a', {
    enrollments: [{ id: 'e1', profile_id: 'user-a', course_id: 'c1', enrolled_at: '2026-12-04T10:00:00Z', completed_at: null }],
    courses: [courseRow('c1')],
    course_progress: [],
    course_modules: [{ id: 'm1', course_id: 'c1', position: 1 }],
    lessons: [{ id: 'l1', module_id: 'm1', title: 'İlk ders', position: 1 }],
  });
  const repo = new SupabaseCatalogRepository({ client: client as never, accountScope: scope });
  const result = await repo.listLearnerCourses('user-a', 0, false, true);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.data.items).toHaveLength(1);
  const entry = result.data.items[0]!;
  expect(entry.course.id).toBe('c1');
  expect(entry.progress.percent).toBe(0);
  expect(entry.progress.lastLessonId).toBe('l1');
  expect(entry.lastLessonTitle).toBe('İlk ders');
});

it('filters active and completed segments from enrollment progress', async () => {
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const base = {
    enrollments: [
      { id: 'e1', profile_id: 'user-a', course_id: 'c1', enrolled_at: '2026-12-04T10:00:00Z', completed_at: null },
      { id: 'e2', profile_id: 'user-a', course_id: 'c2', enrolled_at: '2026-12-03T10:00:00Z', completed_at: null },
    ],
    courses: [courseRow('c1'), courseRow('c2')],
    course_progress: [
      { id: 'p1', profile_id: 'user-a', course_id: 'c1', percent: 40, completed_lessons: 2, total_lessons: 5, completed_modules: 0, total_modules: 1, last_lesson_id: null, last_activity_at: '2026-12-04T11:00:00Z', completed_at: null },
      { id: 'p2', profile_id: 'user-a', course_id: 'c2', percent: 100, completed_lessons: 5, total_lessons: 5, completed_modules: 1, total_modules: 1, last_lesson_id: null, last_activity_at: '2026-12-03T11:00:00Z', completed_at: '2026-12-03T12:00:00Z' },
    ],
    course_modules: [], lessons: [],
  };
  const scopeA = new AccountScopeManager(); scopeA.transitionAccount('user-a');
  const active = await new SupabaseCatalogRepository({ client: clientWithTables('user-a', base).client as never, accountScope: scopeA })
    .listLearnerCourses('user-a', 0, false);
  const scopeB = new AccountScopeManager(); scopeB.transitionAccount('user-a');
  const completed = await new SupabaseCatalogRepository({ client: clientWithTables('user-a', base).client as never, accountScope: scopeB })
    .listLearnerCourses('user-a', 0, true);
  expect(active.ok && active.data.items.map((item) => item.course.id)).toEqual(['c1']);
  expect(completed.ok && completed.data.items.map((item) => item.course.id)).toEqual(['c2']);
});

it('paginates enrollments deterministically', async () => {
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const enrollments = Array.from({ length: 21 }, (_, index) => ({
    id: `e${index}`, profile_id: 'user-a', course_id: `c${index}`,
    enrolled_at: `2026-12-${String(20 - index).padStart(2, '0')}T10:00:00Z`, completed_at: null,
  }));
  const courses = Array.from({ length: 21 }, (_, index) => courseRow(`c${index}`));
  const { client, calls } = clientWithTables('user-a', { enrollments, courses, course_progress: [], course_modules: [], lessons: [] });
  const repo = new SupabaseCatalogRepository({ client: client as never, accountScope: scope });
  const result = await repo.listLearnerCourses('user-a', 0, false);
  expect(result.ok && result.data.hasMore).toBe(true);
  expect(result.ok && result.data.nextCursor).toBe('20');
  expect(calls).toContainEqual(['enrollments', 'eq', ['profile_id', 'user-a']]);
});
