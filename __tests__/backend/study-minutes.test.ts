import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';

test('study minutes call the idempotent server RPC and return its receipt', async () => {
  const rpc = jest.fn().mockResolvedValue({ data: { today_minutes: 20, goal_minutes: 15, goal_met: true, streak: 2 }, error: null });
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'user-a' } } }, error: null }) }, rpc } as unknown as SupabaseClient<Database>;
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const repo = new SupabaseLearningRepository({ client, accountScope: scope });
  const result = await repo.recordStudyMinutes({ minutes: 5, operationId: 'op-1' });
  expect(result.ok).toBe(true);
  expect(rpc).toHaveBeenCalledWith('record_study_minutes_v2', { p_minutes: 5, p_operation_id: 'op-1' });
  if (result.ok) expect(result.data.todayMinutes).toBe(20);
});
