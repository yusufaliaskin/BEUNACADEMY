import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';

const rpc = jest.fn();
const client = {
  auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } }, error: null }) },
  rpc,
};
const repo = (accountScope?: AccountScopeManager) =>
  new SupabaseLearningRepository({ client: client as never, accountScope, now: () => '2026-12-15T00:00:00.000Z' });
const input = { lessonId: 'lesson-1' as never, operationId: 'op-1' as never };

beforeEach(() => rpc.mockReset());

test('server success returns the authoritative row and is not localOnly', async () => {
  rpc.mockResolvedValue({
    data: { id: 'lp-1', courseId: 'course-1', status: 'in_progress', revision: 4, progressPercent: 10, positionSeconds: 5 },
    error: null,
  });
  const result = await repo().markLessonStarted(input);
  expect(result.ok && result.data).toMatchObject({ id: 'lp-1', revision: 4, courseId: 'course-1' });
  expect(result.ok && (result.data as { localOnly?: boolean }).localOnly).toBeFalsy();
});

test.each(['PGRST202', '42883'])('A02 lesson-start: schema-missing %s falls back to an explicit localOnly marker', async (code) => {
  rpc.mockResolvedValue({ data: null, error: { code, message: 'function api_start_lesson does not exist' } });
  const result = await repo().markLessonStarted(input);
  expect(result.ok).toBe(true);
  expect(result.ok && result.data).toMatchObject({ localOnly: true, revision: 0, status: 'in_progress' });
});

test.each([
  ['28000', 'AUTH_REQUIRED'],
  ['42501', 'FORBIDDEN'],
])('A02 lesson-start: server error %s is returned as a typed error, never a fake success', async (code, expected) => {
  rpc.mockResolvedValue({ data: null, error: { code, message: 'denied' } });
  const result = await repo().markLessonStarted(input);
  expect(result.ok).toBe(false);
  expect(!result.ok && result.error.code).toBe(expected);
});

test('A02 lesson-start: a thrown/network failure is an error, not a localOnly success', async () => {
  rpc.mockRejectedValue(new TypeError('Network request failed'));
  const result = await repo().markLessonStarted(input);
  expect(result.ok).toBe(false);
  expect(!result.ok && result.error.code).toBe('NETWORK');
});

test('A02 lesson-start: a successful call with an empty body is an error rather than a fake row', async () => {
  rpc.mockResolvedValue({ data: null, error: null });
  const result = await repo().markLessonStarted(input);
  expect(result.ok).toBe(false);
});

test('A02 lesson-start: aborts and rejects stale result when the account changes mid-request', async () => {
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-1');
  rpc.mockImplementationOnce(async () => {
    scope.transitionAccount('user-2');
    return {
      data: { id: 'lp-1', courseId: 'course-1', status: 'in_progress', revision: 4, progressPercent: 10, positionSeconds: 5 },
      error: null,
    };
  });
  const result = await repo(scope).markLessonStarted(input);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.causeCode).toBe('ABORT_ERR');
});
