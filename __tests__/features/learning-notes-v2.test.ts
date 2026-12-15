/* eslint-disable import/first */
const mockHolder: { client: unknown } = { client: null };
jest.mock('expo-crypto', () => ({ randomUUID: () => 'op-uuid-1' }));
jest.mock('@/services/supabase/client', () => ({ getSupabaseClient: () => ({ ok: true, data: mockHolder.client }) }));

import { deleteLessonNote, saveLessonNote } from '@/features/learning/data/learningNotesRepository';
import { defaultAccountScopeManager as scope } from '@/services/auth/accountScope';

const rpc = jest.fn();
const limit = jest.fn();
const from = jest.fn(() => {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    is: () => q,
    limit,
    abortSignal: () => q,
    insert: jest.fn(() => { throw new Error('direct insert forbidden'); }),
    update: jest.fn(() => { throw new Error('direct update forbidden'); }),
  };
  return q;
});

beforeEach(() => {
  rpc.mockReset();
  limit.mockReset();
  from.mockClear();
  scope.transitionAccount('user-1');
  mockHolder.client = { rpc, from };
});

afterEach(() => scope.transitionAccount(null));

test('saveLessonNote calls api_save_learning_note_v2 with expected_revision and operation_id', async () => {
  rpc.mockResolvedValue({ data: { id: 'n1', body: 'Hello', revision: 2, updated_at: '2026-12-15T00:00:00Z' }, error: null });
  const saved = await saveLessonNote({
    userId: 'user-1', courseId: 'c1', lessonId: 'l1', body: 'Hello',
    existing: { id: 'n1', body: 'Old', revision: 1, updatedAt: '2026-12-14T00:00:00Z' },
    operationId: 'custom-op-1',
  }, scope);
  expect(rpc).toHaveBeenCalledWith('api_save_learning_note_v2', {
    p_lesson_id: 'l1', p_body: 'Hello', p_expected_revision: 1, p_operation_id: 'custom-op-1', p_course_id: 'c1',
  });
  expect(saved).toEqual({ id: 'n1', body: 'Hello', revision: 2, updatedAt: '2026-12-15T00:00:00Z' });
});

test('saveLessonNote maps 40001 to CONFLICT, 55P03 to retryable, and PGRST202 to fail-closed PENDING', async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: '40001', message: 'stale_note_revision' } });
  await expect(saveLessonNote({ userId: 'user-1', courseId: 'c1', lessonId: 'l1', body: 'A' }, scope))
    .rejects.toMatchObject({ name: 'AppError', code: 'CONFLICT', causeCode: '40001', retryable: false });

  rpc.mockResolvedValueOnce({ data: null, error: { code: '55P03', message: 'lock_not_available' } });
  await expect(saveLessonNote({ userId: 'user-1', courseId: 'c1', lessonId: 'l1', body: 'A' }, scope))
    .rejects.toMatchObject({ name: 'AppError', code: 'CONFLICT', causeCode: '55P03', retryable: true });

  rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'missing' } });
  await expect(saveLessonNote({ userId: 'user-1', courseId: 'c1', lessonId: 'l1', body: 'A' }, scope))
    .rejects.toMatchObject({ name: 'AppError', code: 'PENDING', messageKey: 'learning.notesServicePending' });
});

test('deleteLessonNote calls api_delete_learning_note_v2 directly with structured input', async () => {
  rpc.mockResolvedValue({ data: { deleted: true, revision: 3 }, error: null });
  await deleteLessonNote({ userId: 'user-1', lessonId: 'l1', expectedRevision: 2, operationId: 'del-op-1' }, scope);
  expect(rpc).toHaveBeenCalledWith('api_delete_learning_note_v2', {
    p_lesson_id: 'l1', p_expected_revision: 2, p_operation_id: 'del-op-1',
  });
});

test('deleteLessonNote legacy signature resolves lesson_id & revision read-only then calls api_delete_learning_note_v2', async () => {
  limit.mockResolvedValue({ data: [{ lesson_id: 'l1', revision: 4 }], error: null });
  rpc.mockResolvedValue({ data: { deleted: true, revision: 5 }, error: null });
  await deleteLessonNote('user-1', 'n1', scope);
  expect(rpc).toHaveBeenCalledWith('api_delete_learning_note_v2', {
    p_lesson_id: 'l1', p_expected_revision: 4, p_operation_id: 'op-uuid-1',
  });
});
