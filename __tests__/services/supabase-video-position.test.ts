import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';

function makeClient(rpc: jest.Mock) {
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-a' } } } }) },
    rpc,
  } as unknown as SupabaseClient<Database>;
}

describe('SupabaseLearningRepository video position', () => {
  it('persists through api_save_video_position and returns server revision', async () => {
    const rpc = jest.fn(async () => ({
      data: {
        lessonId: 'lesson-1',
        positionSeconds: 42,
        revision: 3,
        updatedAt: '2026-12-03T10:00:00Z',
      },
      error: null,
    }));
    const scope = new AccountScopeManager();
    scope.transitionAccount('user-a');
    const repo = new SupabaseLearningRepository({ client: makeClient(rpc), accountScope: scope });
    const res = await repo.saveVideoPosition({ lessonId: 'lesson-1', positionSeconds: 41.9, revision: 2 });
    expect(res.ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('api_save_video_position', {
      p_lesson: 'lesson-1',
      p_position_seconds: 41,
      p_revision: 2,
    });
    if (res.ok) {
      expect(res.data.positionSeconds).toBe(42);
      expect(res.data.revision).toBe(3);
    }
  });

  it('rejects invalid positions before any network call', async () => {
    const rpc = jest.fn();
    const scope = new AccountScopeManager();
    scope.transitionAccount('user-a');
    const repo = new SupabaseLearningRepository({ client: makeClient(rpc), accountScope: scope });
    const res = await repo.saveVideoPosition({ lessonId: 'lesson-1', positionSeconds: -1, revision: 0 });
    expect(res.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
});
