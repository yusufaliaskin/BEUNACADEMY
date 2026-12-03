import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';

function scope(userId: string | null) {
  const manager = new AccountScopeManager();
  manager.transitionAccount(userId);
  return manager;
}

function clientWith(rows: unknown[], calls: { upserts: unknown[]; deletes: string[] }) {
  const listBuilder = {
    select: () => listBuilder,
    eq: () => listBuilder,
    order: async () => ({ data: rows, error: null }),
  };
  const deleteBuilder = {
    eq: (column: string, value: unknown) => {
      calls.deletes.push(`${column}=${String(value)}`);
      return deleteBuilder;
    },
    then: (resolve: (value: { error: null }) => unknown) => Promise.resolve({ error: null }).then(resolve),
  };
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-a' } } } }) },
    from: (table: string) => {
      expect(table).toBe('course_bookmarks');
      return {
        select: () => listBuilder,
        upsert: async (row: unknown) => {
          calls.upserts.push(row);
          return { error: null };
        },
        delete: () => deleteBuilder,
      };
    },
  } as unknown as SupabaseClient<Database>;
}

describe('SupabaseBookmarkRepository on course_bookmarks', () => {
  it('lists own bookmarks without legacy saved_items', async () => {
    const repo = new SupabaseBookmarkRepository({
      client: clientWith(
        [{ course_id: 'course-1', profile_id: 'user-a', created_at: '2026-12-01T10:00:00Z' }],
        { upserts: [], deletes: [] },
      ),
      accountScope: scope('user-a'),
    });
    const res = await repo.listBookmarks();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toHaveLength(1);
      expect(res.data[0]).toMatchObject({
        itemId: 'course-1',
        itemType: 'course',
        bookmarked: true,
      });
    }
  });

  it('upserts desired state and deletes when unbookmarked', async () => {
    const calls = { upserts: [] as unknown[], deletes: [] as string[] };
    const repo = new SupabaseBookmarkRepository({
      client: clientWith([], calls),
      accountScope: scope('user-a'),
    });
    const on = await repo.setBookmark({
      itemType: 'course',
      itemId: 'course-1',
      desiredState: true,
      expectedRevision: 1,
      operationId: 'op-bookmark-1',
    });
    expect(on.ok).toBe(true);
    expect(calls.upserts[0]).toMatchObject({ profile_id: 'user-a', course_id: 'course-1' });

    const off = await repo.setBookmark({
      itemType: 'course',
      itemId: 'course-1',
      desiredState: false,
      expectedRevision: 2,
      operationId: 'op-bookmark-2',
    });
    expect(off.ok).toBe(true);
    expect(calls.deletes).toEqual(['profile_id=user-a', 'course_id=course-1']);
  });
});
