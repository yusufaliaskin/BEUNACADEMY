import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { SupabaseNotificationRepository } from '@/features/notifications/data/supabaseNotificationRepository';

const rows = [
  { id: 'n-all', audience: 'all', user_id: null, type: 'system', title: 'Herkes', body: 'x', href: null, created_at: '2026-12-02T10:00:00Z' },
  { id: 'n-own', audience: 'user', user_id: 'user-a', type: 'system', title: 'Bana', body: 'y', href: '/notifications', created_at: '2026-12-02T11:00:00Z' },
];

function makeClient(reads: { profile_id: string; notification_id: string }[]) {
  const builder = (table: string) => {
    const chain: Record<string, unknown> = {};
    const self = new Proxy(chain, {
      get(_target, key: string) {
        if (key === 'then') {
          return (resolve: (value: { data: unknown; error: null }) => unknown) => {
            if (table === 'notification_reads') return Promise.resolve({ data: reads, error: null }).then(resolve);
            return Promise.resolve({ data: rows, error: null }).then(resolve);
          };
        }
        if (key === 'range') return async () => ({ data: table === 'notifications' ? rows : rows.map((r) => ({ id: r.id })), error: null });
        if (key === 'upsert') return async (payload: unknown) => {
          if (Array.isArray(payload)) reads.push(...(payload as typeof reads));
          return { data: null, error: null };
        };
        return () => self;
      },
    });
    return self;
  };
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-a' } } } }) },
    from: (table: string) => builder(table),
  } as unknown as SupabaseClient<Database>;
}

describe('SupabaseNotificationRepository on hosted notifications', () => {
  it('merges notification_reads into visibility rows', async () => {
    const repo = new SupabaseNotificationRepository({
      client: makeClient([{ profile_id: 'user-a', notification_id: 'n-own' }]),
      accountScope: (() => {
        const scope = new AccountScopeManager();
        scope.transitionAccount('user-a');
        return scope;
      })(),
    });
    const res = await repo.listNotifications();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.items.map((n) => n.id)).toEqual(['n-all', 'n-own']);
      expect(res.data.items.find((n) => n.id === 'n-own')?.read).toBe(true);
      expect(res.data.items.find((n) => n.id === 'n-all')?.read).toBe(false);
    }
  });

  it('records reads via notification_reads and gates push without a provider', async () => {
    const reads: { profile_id: string; notification_id: string }[] = [];
    const repo = new SupabaseNotificationRepository({
      client: makeClient(reads),
      accountScope: (() => {
        const scope = new AccountScopeManager();
        scope.transitionAccount('user-a');
        return scope;
      })(),
    });
    const marked = await repo.markNotificationRead('n-all');
    expect(marked.ok).toBe(true);
    expect(reads).toEqual([{ profile_id: 'user-a', notification_id: 'n-all' }]);

    const push = await repo.registerDeviceToken({ token: 'ExponentPushToken[x]', platform: 'android' });
    expect(push.ok).toBe(false);
    if (!push.ok) expect(push.error.code).toBe('FORBIDDEN');
  });
});
