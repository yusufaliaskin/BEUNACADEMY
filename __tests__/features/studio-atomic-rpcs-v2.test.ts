/* eslint-disable import/first */
jest.mock('expo-crypto', () => ({ randomUUID: () => 'studio-op-1' }));

import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';

const rpc = jest.fn();
const readByTable = new Map<string, unknown>();

function makeClient() {
  const makeQuery = (table: string) => {
    const q: Record<string, unknown> = {
      select: () => q,
      eq: () => q,
      order: () => q,
      limit: () => q,
      abortSignal: () => q,
      maybeSingle: async () => ({ data: readByTable.get(table) ?? null, error: null }),
      insert: () => { throw new Error(`direct insert on ${table} forbidden`); },
      update: () => { throw new Error(`direct update on ${table} forbidden`); },
      upsert: () => { throw new Error(`direct upsert on ${table} forbidden`); },
      delete: () => { throw new Error(`direct delete on ${table} forbidden`); },
    };
    return q;
  };
  return {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'admin-1' } } }, error: null }),
    },
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: 'admin-1', role: 'admin', account_status: 'active' }, error: null }),
            }),
          }),
        };
      }
      return makeQuery(table);
    },
    rpc: (fn: string, args?: unknown) => {
      const promise = Promise.resolve(rpc(fn, args));
      return {
        abortSignal: () => promise,
        then: promise.then.bind(promise),
      };
    },
  };
}

const repo = () => new SupabaseStudioRepository({ client: makeClient() as never });

beforeEach(() => {
  rpc.mockReset();
  readByTable.clear();
});

test('restoreVersion calls api_restore_course_v2, never api_restore_course, and fails closed on PGRST202', async () => {
  readByTable.set('course_revisions', { revision: 3 });
  readByTable.set('courses', {
    id: 'c1', slug: 'c1', title: 'Course', subtitle: '', description: '', level: 'beginner',
    published: true, total_lessons: 1, content_version: 7, category_id: null,
  });
  rpc.mockResolvedValueOnce({ data: { revision: 4, content_version: 8 }, error: null });

  const okRes = await repo().restoreVersion('c1', 'rev-id-3');
  expect(okRes.ok).toBe(true);
  expect(rpc).toHaveBeenCalledWith('api_restore_course_v2', {
    p_course_id: 'c1', p_source_revision: 3, p_expected_course_version: 7, p_operation_id: 'studio-op-1',
  });

  rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'missing' } });
  const pendingRes = await repo().restoreVersion('c1', 'rev-id-3');
  expect(!pendingRes.ok && pendingRes.error.code).toBe('PENDING');
  expect(rpc).not.toHaveBeenCalledWith('api_restore_course', expect.anything());
});

test('createAnnouncement calls api_create_announcement_v2 with p_operation_id', async () => {
  rpc.mockResolvedValue({
    data: { id: 'ann-1', title: 'T', body: 'B', audience: 'all', published: true, created_at: '2026-12-15T00:00:00Z' },
    error: null,
  });
  const res = await repo().createAnnouncement({ title: 'T', body: 'B', audience: 'all', published: true });
  expect(res.ok && res.data.id).toBe('ann-1');
  expect(rpc).toHaveBeenCalledWith('api_create_announcement_v2', {
    p_title: 'T', p_body: 'B', p_audience: 'all', p_published: true, p_operation_id: 'studio-op-1',
  });
});

test('savePath calls api_save_learning_path_v2 with no direct table DML', async () => {
  rpc.mockResolvedValue({ data: { id: 'path-1', updated_at: '2026-12-15T00:00:00Z' }, error: null });
  const res = await repo().savePath({
    slug: 'p1', title: 'Path', level: 'beginner', published: true, courseIds: ['c1', 'c2'],
  });
  expect(res.ok && res.data.id).toBe('path-1');
  expect(rpc).toHaveBeenCalledWith('api_save_learning_path_v2', expect.objectContaining({
    p_slug: 'p1', p_course_ids: ['c1', 'c2'], p_operation_id: 'studio-op-1',
  }));
});

test('saveFinal & setFinalPublished call v2 RPCs with zero direct final_answer_options DML', async () => {
  readByTable.set('courses', { content_version: 5 });
  readByTable.set('course_finals', { course_id: 'c1' });
  rpc.mockResolvedValueOnce({ data: { final_id: 'final-1', question_count: 1, content_version: 6 }, error: null });

  const res = await repo().saveFinal({
    courseId: 'c1', title: 'Final', description: null, passPercent: 70, timeLimitSeconds: null,
    questions: [{
      type: 'single', prompt: 'Q1', explanation: '', points: 10,
      options: ['A', 'B'], correctIndexes: [0],
    }],
  });
  expect(res.ok && res.data).toEqual({ finalId: 'final-1', questionCount: 1 });
  expect(rpc).toHaveBeenCalledWith('api_save_course_final_v2', expect.objectContaining({
    p_course_id: 'c1', p_expected_course_version: 5, p_operation_id: 'studio-op-1',
  }));

  rpc.mockResolvedValueOnce({ data: { final_id: 'final-1', published: true, content_version: 7 }, error: null });
  const pubRes = await repo().setFinalPublished('final-1', true);
  expect(pubRes.ok).toBe(true);
  expect(rpc).toHaveBeenCalledWith('api_set_course_final_published_v2', {
    p_course_id: 'c1', p_published: true, p_expected_course_version: 5, p_operation_id: 'studio-op-1',
  });
});

test('saveLessonBlocks calls api_save_lesson_blocks_v2 and maps 40001 to CONFLICT', async () => {
  rpc.mockResolvedValueOnce({ data: { count: 2, blocks_version: 4 }, error: null });
  const res = await repo().saveLessonBlocks('l1', [{ id: 'b1', type: 'text', payload: { text: 'hi' } }], 3, 'Title');
  expect(res.ok && res.data).toEqual({ blocks: 2 });
  expect(rpc).toHaveBeenCalledWith('api_save_lesson_blocks_v2', {
    p_lesson_id: 'l1',
    p_blocks: [{ id: 'b1', type: 'text', payload: { text: 'hi' } }],
    p_expected_version: 3,
    p_operation_id: 'studio-op-1',
    p_title: 'Title',
  });

  rpc.mockResolvedValueOnce({ data: null, error: { code: '40001', message: 'stale_lesson_version' } });
  const conflict = await repo().saveLessonBlocks('l1', [], 3);
  expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
});

describe('passPercent 0..100 integer validation', () => {
  const sampleQuestion = {
    type: 'single' as const,
    prompt: 'Q1',
    explanation: '',
    points: 10,
    options: ['A', 'B'],
    correctIndexes: [0],
  };

  it.each([0, 70, 100])('saveFinal accepts valid boundary integer passPercent=%p', async (passPercent) => {
    readByTable.set('courses', { content_version: 5 });
    rpc.mockResolvedValueOnce({ data: { final_id: 'final-1', question_count: 1, content_version: 6 }, error: null });

    const res = await repo().saveFinal({
      courseId: 'c1',
      title: 'Final',
      description: null,
      passPercent,
      timeLimitSeconds: null,
      questions: [sampleQuestion],
    });
    expect(res.ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('api_save_course_final_v2', expect.objectContaining({
      p_pass_percent: passPercent,
    }));
  });

  it.each([-1, 101, 70.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'saveFinal rejects invalid passPercent=%p before calling RPC',
    async (passPercent) => {
      const res = await repo().saveFinal({
        courseId: 'c1',
        title: 'Final',
        description: null,
        passPercent,
        timeLimitSeconds: null,
        questions: [sampleQuestion],
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('VALIDATION');
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it.each([-1, 101, 70.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'saveQuizQuestions rejects invalid passPercent=%p before any table write or RPC',
    async (passPercent) => {
      const res = await repo().saveQuizQuestions({
        lessonId: 'l1',
        title: 'Quiz',
        passPercent,
        questions: [sampleQuestion],
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('VALIDATION');
      expect(rpc).not.toHaveBeenCalled();
    },
  );
});
