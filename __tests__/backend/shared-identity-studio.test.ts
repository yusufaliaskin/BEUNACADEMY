import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';
import { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';

const settings = {
  profile_id: 'account-a', theme_preference: 'system', language: 'tr', timezone: 'Europe/Istanbul',
  daily_goal_minutes: 15, notify_course_updates: true, notify_reminders: false,
  notify_announcements: true, reduce_motion: false, high_contrast: false, revision: 4,
  updated_at: '2026-12-02T00:00:00Z',
};

function fixture(respond: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
  const fetcher = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => respond(new URL(String(input)), init));
  const client = createClient<Database>('https://fixture.supabase.co', 'sb_publishable_fixture', {
    auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetcher },
  });
  jest.spyOn(client.auth, 'getSession').mockResolvedValue({
    data: { session: { user: { id: 'account-a' } } }, error: null,
  } as Awaited<ReturnType<typeof client.auth.getSession>>);
  const accountScope = new AccountScopeManager();
  accountScope.transitionAccount('account-a');
  return { client, accountScope, fetcher, profile: new SupabaseProfileRepository({ client, accountScope }) };
}

test('shared settings map actual values and guard a stale revision', async () => {
  const { profile, fetcher } = fixture((_url, init) => Response.json(init?.method === 'PATCH' ? [] : settings));
  expect(await profile.getPreferences('account-a')).toMatchObject({
    ok: true, data: { remindersEnabled: false, notifyAnnouncements: true },
  });
  expect(await profile.updatePreferences({ remindersEnabled: true, notifyAnnouncements: false }, 'account-a'))
    .toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  const patch = fetcher.mock.calls.find(([, request]) => request?.method === 'PATCH');
  const target = new URL(String(patch?.[0]));
  expect(target.pathname).toBe('/rest/v1/user_settings');
  expect(target.searchParams.get('profile_id')).toBe('eq.account-a');
  expect(target.searchParams.get('revision')).toBe('eq.4');
  expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ notify_reminders: true, notify_announcements: false, revision: 5 });
});

test('rejects a query bound to a previous account without fetching private data', async () => {
  const { profile, fetcher } = fixture(() => Response.json(settings));
  expect(await profile.getPreferences('account-b')).toMatchObject({ ok: false, error: { causeCode: 'ABORT_ERR' } });
  expect(fetcher).not.toHaveBeenCalled();
});

test('discards settings already in flight when the account changes', async () => {
  let respond!: (response: Response) => void;
  let requestStarted!: () => void;
  const reply = new Promise<Response>((resolve) => { respond = resolve; });
  const started = new Promise<void>((resolve) => { requestStarted = resolve; });
  const { profile, accountScope } = fixture(() => {
    requestStarted();
    return reply;
  });
  const pending = profile.getPreferences('account-a');
  await started;
  accountScope.transitionAccount('account-b');
  respond(Response.json(settings));
  expect(await pending).toMatchObject({ ok: false, error: { causeCode: 'ABORT_ERR' } });
});

test('updates only editable profile fields and returns the role from the server', async () => {
  const row = {
    id: 'account-a', display_name: 'Öğrenci', username: null, avatar_url: null, bio: null,
    role: 'user', onboarding_completed: false, revision: 2,
    created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z',
  };
  const { profile, fetcher } = fixture((_url, init) => Response.json(init?.method === 'PATCH'
    ? [{ ...row, display_name: 'Yeni ad', revision: 3 }] : row));
  expect(await profile.updateProfile({ displayName: ' Yeni ad ' }, 'account-a')).toMatchObject({
    ok: true, data: { id: 'account-a', displayName: 'Yeni ad', role: 'user' },
  });
  const patch = fetcher.mock.calls.find(([, request]) => request?.method === 'PATCH');
  expect(new URL(String(patch?.[0])).searchParams.get('revision')).toBe('eq.2');
  expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ display_name: 'Yeni ad', revision: 3 });
});

test('Studio publish goes through the shared RPC before reading the result', async () => {
  const { client, accountScope, fetcher } = fixture((url) => {
    if (url.pathname.endsWith('/profiles')) return Response.json([{ id: 'account-a', role: 'admin' }]);
    if (url.pathname.endsWith('/rpc/api_publish_course')) return Response.json({ revision: 1 });
    return Response.json([{ id: 'course-one', slug: 'one', published: true }]);
  });
  const result = await new SupabaseStudioRepository({ client, accountScope }).setCoursePublished('course-one', true);
  expect(result).toMatchObject({ ok: true, data: { id: 'course-one', published: true } });
  const requests = fetcher.mock.calls.map(([url, init]) => [new URL(String(url)).pathname, init?.method]);
  expect(requests).toEqual([
    ['/rest/v1/profiles', 'GET'], ['/rest/v1/rpc/api_publish_course', 'POST'], ['/rest/v1/courses', 'GET'],
  ]);
});

test('Studio denies a student before issuing a publish request', async () => {
  const { client, accountScope, fetcher } = fixture(() => Response.json([{ id: 'account-a', role: 'user' }]));
  expect(await new SupabaseStudioRepository({ client, accountScope }).setCoursePublished('course-one', true))
    .toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test('canonical enrollment returns the persisted enrollment from the server', async () => {
  const { client, accountScope, fetcher } = fixture((url) => {
    if (url.pathname.endsWith('/rpc/enroll_course_self')) return Response.json({ courseId: 'course-one', enrolled: true });
    return Response.json({
      id: 'enrollment-one', profile_id: 'account-a', course_id: 'course-one',
      enrolled_at: '2026-12-02T00:00:00Z', completed_at: null,
    });
  });
  const catalog = new SupabaseCatalogRepository({ client, accountScope, sharedContract: true });
  expect(await catalog.enroll({ courseId: 'course-one', operationId: 'operation-one' }))
    .toMatchObject({ ok: true, data: { id: 'enrollment-one', profileId: 'account-a' } });
  expect(new URL(String(fetcher.mock.calls[0]?.[0])).pathname).toBe('/rest/v1/rpc/enroll_course_self');
  expect(new URL(String(fetcher.mock.calls[1]?.[0])).searchParams.get('profile_id')).toBe('eq.account-a');
});

test('canonical lesson completion honors the server enrollment decision', async () => {
  const { client, accountScope, fetcher } = fixture((url) => url.pathname.endsWith('/rpc/complete_lesson_self')
    ? Response.json({ code: 'P0001', message: 'ACCESS_DENIED' }, { status: 400 })
    : Response.json([]));
  const learning = new SupabaseLearningRepository({ client, accountScope, sharedContract: true });
  expect(await learning.completeLesson({ lessonId: 'lesson-one', operationId: 'complete-one' }))
    .toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

