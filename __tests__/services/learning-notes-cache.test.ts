import {
  deleteLessonNote,
  getLessonNote,
  saveLessonNote,
} from '@/features/learning/data/learningNotesRepository';
import { defaultAccountScopeManager as scope } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';

jest.mock('@/services/supabase/client', () => ({ getSupabaseClient: jest.fn() }));

const row = { id: 'note-1', body: 'Original', revision: 1, updated_at: '2026-12-07' };
const read = jest.fn<Promise<{ data: (typeof row & { lesson_id?: string })[]; error: null }>, []>();
const write = jest.fn();
const rpc = jest.fn();
const from = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  scope.transitionAccount('user-a');
  read.mockResolvedValue({ data: [{ ...row, lesson_id: 'lesson-1' }], error: null });
  write.mockResolvedValue({ data: row, error: null });
  rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'api_save_learning_note_v2') {
      return { data: { ...row, body: args.p_body, revision: args.p_expected_revision ? Number(args.p_expected_revision) + 1 : 1 }, error: null };
    }
    return { data: { deleted: true, revision: 3 }, error: null };
  });
  from.mockImplementation(() => {
    const query = {
      select: () => query,
      eq: () => query,
      is: () => query,
      order: () => query,
      limit: read,
      abortSignal: () => query,
      insert: () => query,
      update: () => query,
      single: write,
      then: (resolve: (value: { error: null }) => unknown) => write().then(resolve),
    };
    return query;
  });
  (getSupabaseClient as jest.Mock).mockReturnValue({ ok: true, data: { from, rpc } });
});

afterEach(() => {
  scope.transitionAccount(null);
});

it('reuses both a pending lookup and a cached empty result on lesson 1 → 2 → 1', async () => {
  read.mockResolvedValueOnce({ data: [], error: null });
  await expect(Promise.all([
    getLessonNote('user-a', 'lesson-1'),
    getLessonNote('user-a', 'lesson-1'),
  ])).resolves.toEqual([null, null]);
  await expect(getLessonNote('user-a', 'lesson-2')).resolves.toMatchObject({ body: row.body });
  await expect(getLessonNote('user-a', 'lesson-1')).resolves.toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
});

it('invalidates on account switch and logout, including when the same account signs in again', async () => {
  await getLessonNote('user-a', 'lesson-1');
  scope.transitionAccount('user-b');
  read.mockResolvedValueOnce({ data: [{ ...row, body: 'Account B' }], error: null });
  await expect(getLessonNote('user-b', 'lesson-1')).resolves.toMatchObject({ body: 'Account B' });
  await expect(getLessonNote('user-a', 'lesson-1')).rejects.toThrow('ACCOUNT_CHANGED');
  scope.transitionAccount('user-a');
  await getLessonNote('user-a', 'lesson-1');
  scope.transitionAccount(null);
  await expect(getLessonNote('user-a', 'lesson-1')).rejects.toThrow('ACCOUNT_CHANGED');
  scope.transitionAccount('user-a');
  await getLessonNote('user-a', 'lesson-1');
  expect(read).toHaveBeenCalledTimes(4);
});

it('rejects an old-epoch response even if the same account has signed back in', async () => {
  let resolveRead!: (value: { data: (typeof row)[]; error: null }) => void;
  read.mockReturnValueOnce(new Promise((resolve) => { resolveRead = resolve; }));
  const pending = getLessonNote('user-a', 'lesson-1');
  scope.transitionAccount(null);
  scope.transitionAccount('user-a');
  resolveRead({ data: [{ ...row, body: 'Previous session' }], error: null });

  await expect(pending).rejects.toThrow('ACCOUNT_CHANGED');
  await expect(getLessonNote('user-a', 'lesson-1')).resolves.toMatchObject({ body: row.body });
  expect(read).toHaveBeenCalledTimes(2);
});

it('invalidates the cached lookup after create, update and delete', async () => {
  const input = { userId: 'user-a', courseId: 'course-1', lessonId: 'lesson-1', body: row.body };
  read.mockResolvedValueOnce({ data: [], error: null });
  await expect(getLessonNote(input.userId, input.lessonId)).resolves.toBeNull();

  const created = await saveLessonNote(input);
  await expect(getLessonNote(input.userId, input.lessonId)).resolves.toEqual(created);

  read.mockResolvedValueOnce({ data: [{ ...row, body: 'Updated', revision: 2 }], error: null });
  await saveLessonNote({ ...input, body: 'Updated', existing: created });
  await expect(getLessonNote(input.userId, input.lessonId)).resolves.toMatchObject({ body: 'Updated', revision: 2 });

  read.mockResolvedValueOnce({ data: [{ ...row, lesson_id: 'lesson-1', revision: 2 }], error: null });
  read.mockResolvedValueOnce({ data: [], error: null });
  await deleteLessonNote(input.userId, created.id);
  await expect(getLessonNote(input.userId, input.lessonId)).resolves.toBeNull();
  expect(read).toHaveBeenCalledTimes(5);
});
