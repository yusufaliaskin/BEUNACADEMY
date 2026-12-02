import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';

test('replaying an offline-created note inserts the persisted ID without re-enqueue', async () => {
  const enqueue = jest.fn();
  const insert = jest.fn((row: Record<string, unknown>) => ({ select: () => ({ maybeSingle: async () => ({ data: { ...row, deleted_at: null, created_at: '2026-01-01', updated_at: '2026-01-01' }, error: null }) }) }));
  const query = { eq: () => query, maybeSingle: async () => ({ data: null, error: null }) };
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } }, error: null }) }, from: () => ({ select: () => query, insert }) } as unknown as SupabaseClient<Database>;
  const scope = new AccountScopeManager(); scope.transitionAccount('a');
  const repo = new SupabaseLearningRepository({ client, accountScope: scope, outbox: { enqueue } as never });
  const result = await repo.saveNote({ noteId: 'persisted', lessonId: 'lesson', body: 'Not', expectedRevision: 0, operationId: 'op', replay: true });
  expect(result.ok).toBe(true);
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ id: 'persisted', operation_id: 'op', revision: 1 }));
  expect(enqueue).not.toHaveBeenCalled();
});
