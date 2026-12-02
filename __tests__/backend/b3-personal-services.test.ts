import { QueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import type { StudyPlanEvent } from '@/contracts/models';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import {
  sanitizeProfileUpdate,
  validateAvatarStoragePath,
} from '@/features/profile/domain/profileValidation';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import {
  mergePartialStudyPlans,
  validateStudyPlanInput,
} from '@/features/calendar/domain/calendarValidation';
import { SupabaseCalendarRepository } from '@/features/calendar/data/supabaseCalendarRepository';
import { validateNotificationRoute } from '@/features/notifications/domain/routeAllowlist';
import { SupabaseNotificationRepository } from '@/features/notifications/data/supabaseNotificationRepository';
import { SupabaseDownloadRepository } from '@/features/downloads/data/supabaseDownloadRepository';
import { SupabasePersonalRepository } from '@/features/personal/data/supabasePersonalRepository';
import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';

function makeSessionClient(userId: string | null) {
  return {
    getSession: jest.fn(async () => ({
      data: {
        session: userId
          ? {
              user: { id: userId, email: `${userId}@beun.edu.tr`, email_confirmed_at: null },
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            }
          : null,
      },
      error: null,
    })),
  };
}

describe('B3 — Personal Data, Bookmarks, Calendar, Notifications, Downloads & Studio', () => {
  /* ------------------------------------------------------------------------ */
  /* 1. Cross-Account Isolation (A -> B)                                      */
  /* ------------------------------------------------------------------------ */
  it('isolates personal caches and aborts in-flight requests on Account A -> B switch', () => {
    const queryClient = new QueryClient();
    const scope = new AccountScopeManager();
    scope.transitionAccount('user-a', queryClient);

    const keyA = ['account', 'user-a', 'personal', 'bookmarks'];
    queryClient.setQueryData(keyA, [{ id: 'bm-1' }]);
    const sigA = scope.getAbortSignal();

    scope.transitionAccount('user-b', queryClient);
    expect(sigA.aborted).toBe(true);
    expect(queryClient.getQueryData(keyA)).toBeUndefined();
    queryClient.clear();
  });

  /* ------------------------------------------------------------------------ */
  /* 2. Bookmarks: Desired-State & Retry Idempotency                          */
  /* ------------------------------------------------------------------------ */
  it('coalesces rapid bookmark retries with same operationId using desired-state RPC', async () => {
    const rpcMock = jest.fn(async () => ({
      data: {
        id: 'bm-1',
        profile_id: 'user-a',
        item_type: 'course',
        item_id: 'c-1',
        bookmarked: true,
        revision: 2,
        operation_id: 'op-bm-1',
        deleted_at: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      error: null,
    }));

    const client = {
      auth: makeSessionClient('user-a'),
      rpc: rpcMock,
    } as unknown as SupabaseClient<Database>;

    const scope = new AccountScopeManager();
    scope.transitionAccount('user-a');
    const repo = new SupabaseBookmarkRepository({ client, accountScope: scope });

    const [r1, r2] = await Promise.all([
      repo.setBookmark({
        itemType: 'course',
        itemId: 'c-1',
        desiredState: true,
        expectedRevision: 1,
        operationId: 'op-bm-1',
      }),
      repo.setBookmark({
        itemType: 'course',
        itemId: 'c-1',
        desiredState: true,
        expectedRevision: 1,
        operationId: 'op-bm-1',
      }),
    ]);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith('set_bookmark_v2', {
      p_item_type: 'course',
      p_item_id: 'c-1',
      p_desired_state: true,
      p_expected_revision: 1,
      p_operation_id: 'op-bm-1',
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 3. Profile Allowlist & Avatar Path Traversal Guard                       */
  /* ------------------------------------------------------------------------ */
  it('strips/rejects forbidden role or XP fields and blocks avatar path traversal', async () => {
    const injected = sanitizeProfileUpdate({
      displayName: 'Ayşe Yılmaz',
      role: 'admin',
      total_xp: 99999,
      level: 50,
    } as unknown as Record<string, unknown>);

    expect(injected.ok).toBe(false);
    if (!injected.ok) expect(injected.error.code).toBe('FORBIDDEN');

    const badPath1 = validateAvatarStoragePath('user-a', '../user-b/avatar.png');
    expect(badPath1.ok).toBe(false);
    if (!badPath1.ok) expect(badPath1.error.code).toBe('FORBIDDEN');

    const badPath2 = validateAvatarStoragePath('user-a', 'user-b/avatar.png');
    expect(badPath2.ok).toBe(false);

    const goodPath = validateAvatarStoragePath('user-a', 'user-a/profile.webp');
    expect(goodPath.ok).toBe(true);
  });

  it('requires fresh re-auth and confirmation for deleteAccount and gates irreversible action', async () => {
    const client = {
      auth: makeSessionClient('user-a'),
    } as unknown as SupabaseClient<Database>;

    const repo = new SupabaseProfileRepository({ client });
    const missing = await repo.deleteAccount({
      reauthTokenOrPassword: '',
      confirmationPhrase: '',
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('VALIDATION');
  });

  /* ------------------------------------------------------------------------ */
  /* 4. Calendar: Timezone/DST, Bounds, Conflict & Partial Merge              */
  /* ------------------------------------------------------------------------ */
  it('validates IANA timezone, duration bounds (5..480), revision conflict, and preserves out-of-range local plans on partial merge', async () => {
    const badDuration = validateStudyPlanInput({
      title: 'Kısa çalışma',
      startsAtUtc: '2026-03-29T01:30:00Z',
      durationMinutes: 2,
      timezone: 'Europe/Istanbul',
      status: 'planned',
      expectedRevision: 1,
      operationId: 'op-cal-1',
    });
    expect(badDuration.ok).toBe(false);
    if (!badDuration.ok) expect(badDuration.error.code).toBe('VALIDATION');

    const badTz = validateStudyPlanInput({
      title: 'Çalışma',
      startsAtUtc: '2026-03-29T01:30:00Z',
      durationMinutes: 30,
      timezone: 'Invalid/Zone_XYZ',
      status: 'planned',
      expectedRevision: 1,
      operationId: 'op-cal-2',
    });
    expect(badTz.ok).toBe(false);

    const localOutOfRange: StudyPlanEvent = {
      id: 'plan-feb',
      profileId: 'user-a',
      title: 'Şubat Planı',
      notes: null,
      courseId: null,
      lessonId: null,
      startsAtUtc: '2026-02-10T10:00:00Z',
      durationMinutes: 45,
      timezone: 'Europe/Istanbul',
      status: 'planned',
      revision: 1,
      deletedAt: null,
      createdAt: '2026-02-01T00:00:00Z',
      updatedAt: '2026-02-01T00:00:00Z',
    };

    const merged = mergePartialStudyPlans(
      [localOutOfRange],
      [],
      '2026-03-01T00:00:00Z',
      '2026-03-31T23:59:59Z',
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]?.id).toBe('plan-feb');

    // Revision conflict on saveStudyPlan
    const client = {
      auth: makeSessionClient('user-a'),
      from: jest.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'plan-1', profile_id: 'user-a', revision: 5 },
                error: null,
              }),
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient<Database>;

    const calRepo = new SupabaseCalendarRepository({ client });
    const conflictRes = await calRepo.saveStudyPlan({
      id: 'plan-1',
      title: 'Güncel Plan',
      startsAtUtc: '2026-03-10T10:00:00Z',
      durationMinutes: 60,
      timezone: 'Europe/Istanbul',
      status: 'planned',
      expectedRevision: 2,
      operationId: 'op-cal-3',
    });
    expect(conflictRes.ok).toBe(false);
    if (!conflictRes.ok) expect(conflictRes.error.code).toBe('CONFLICT');
  });

  /* ------------------------------------------------------------------------ */
  /* 5. Notifications: Route Allowlist & Push Feature Gate                    */
  /* ------------------------------------------------------------------------ */
  it('blocks unsafe notification routes and feature-gates push token registration', async () => {
    expect(validateNotificationRoute('javascript:alert(1)').ok).toBe(false);
    expect(validateNotificationRoute('https://evil.com/phish').ok).toBe(false);
    expect(validateNotificationRoute('//evil.com').ok).toBe(false);
    expect(validateNotificationRoute('/\\evil.com').ok).toBe(false);
    expect(validateNotificationRoute('/(tabs)/home').ok).toBe(true);
    expect(validateNotificationRoute('/courses/ileri-react').ok).toBe(true);
    expect(validateNotificationRoute('/courses/ileri-react')).toEqual({ ok: true, data: '/course/ileri-react' });
    expect(validateNotificationRoute('/course/ileri-react')).toEqual({ ok: true, data: '/course/ileri-react' });
    expect(validateNotificationRoute('/lessons/ders-1').ok).toBe(false);
    expect(validateNotificationRoute('/courses/../profile').ok).toBe(false);

    const client = {
      auth: makeSessionClient('user-a'),
    } as unknown as SupabaseClient<Database>;

    const notifRepo = new SupabaseNotificationRepository({
      client,
      pushEnabled: false,
    });
    const pushRes = await notifRepo.registerDeviceToken({
      token: 'ExponentPushToken[abc]',
      platform: 'android',
    });
    expect(pushRes.ok).toBe(false);
    if (!pushRes.ok) expect(pushRes.error.code).toBe('FORBIDDEN');
  });

  /* ------------------------------------------------------------------------ */
  /* 6. Downloads & Studio Role Gate                                          */
  /* ------------------------------------------------------------------------ */
  it('denies download entitlements without enrollment and denies Studio access to students', async () => {
    const client = {
      auth: makeSessionClient('student-1'),
      from: jest.fn((table: string) => {
        if (table === 'enrollments') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: 'student-1', role: 'user' },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      }),
    } as unknown as SupabaseClient<Database>;

    const downloadRepo = new SupabaseDownloadRepository({ client });
    const dlRes = await downloadRepo.listDownloadEntitlements('course-1');
    expect(dlRes.ok).toBe(false);
    if (!dlRes.ok) expect(dlRes.error.code).toBe('FORBIDDEN');

    const studioRepo = new SupabaseStudioRepository({ client });
    const studioRes = await studioRepo.listManagedCourses();
    expect(studioRes.ok).toBe(false);
    if (!studioRes.ok) expect(studioRes.error.code).toBe('FORBIDDEN');
  });

  /* ------------------------------------------------------------------------ */
  /* 7. Cross-Account In-Flight Cancellation in B3 & Studio Adapters          */
  /* ------------------------------------------------------------------------ */
  it('aborts in-flight Calendar, Notification, Download, Studio, and Personal requests on Account A -> B switch', async () => {
    const scope = new AccountScopeManager();
    scope.transitionAccount('student-a');

    const resolvers: ((val: unknown) => void)[] = [];
    const delayedClient = {
      auth: {
        getSession: jest.fn(
          () =>
            new Promise((resolve) => {
              resolvers.push(resolve);
            }),
        ),
      },
      from: jest.fn(),
      storage: { from: jest.fn() },
    } as unknown as SupabaseClient<Database>;

    const calendarRepo = new SupabaseCalendarRepository({
      client: delayedClient,
      accountScope: scope,
    });
    const notifRepo = new SupabaseNotificationRepository({
      client: delayedClient,
      accountScope: scope,
    });
    const downloadRepo = new SupabaseDownloadRepository({
      client: delayedClient,
      accountScope: scope,
    });
    const studioRepo = new SupabaseStudioRepository({
      client: delayedClient,
      accountScope: scope,
    });
    const personalRepo = new SupabasePersonalRepository({
      accountScope: scope,
      calendarRepo,
      notificationRepo: notifRepo,
      downloadRepo,
    });

    const pCal = calendarRepo.listStudyPlans({
      fromUtc: '2026-11-01T00:00:00Z',
      toUtc: '2026-11-30T23:59:59Z',
    });
    const pNotif = notifRepo.listNotifications();
    const pDl = downloadRepo.listDownloadEntitlements('course-1');
    const pStudio = studioRepo.listManagedCourses();
    const pPersonal = personalRepo.listStudyPlans({
      fromUtc: '2026-11-01T00:00:00Z',
      toUtc: '2026-11-30T23:59:59Z',
    });

    // Switch account while all 5 requests are mid-flight
    scope.transitionAccount('student-b');
    for (const resolve of resolvers) {
      resolve({
        data: {
          session: {
            user: { id: 'student-a', email: 'a@beun.edu.tr', email_confirmed_at: null },
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
        error: null,
      });
    }

    const results = await Promise.all([pCal, pNotif, pDl, pStudio, pPersonal]);
    for (const res of results) {
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('NETWORK');
        expect(res.error.causeCode).toBe('ABORT_ERR');
      }
    }
  });
});
