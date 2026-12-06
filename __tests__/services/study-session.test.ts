import { getSupabaseClient } from '@/services/supabase/client';
import { getStudyMinutesByDay, getStudyProgress, recordStudyMinutes, resetStudySettingsCacheForTests } from '@/features/learning/data/studySessionRepository';

jest.mock('@/services/supabase/client', () => ({
  getSupabaseClient: jest.fn(),
}));

const mockedClient = getSupabaseClient as jest.MockedFunction<typeof getSupabaseClient>;

function queryChain(result: unknown) {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.gte = () => Promise.resolve(result);
  chain.maybeSingle = () => Promise.resolve(result);
  return chain;
}

describe('study session repository', () => {
  beforeEach(() => { resetStudySettingsCacheForTests(); });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it('records whole minutes through the idempotent RPC', async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: {
        today_minutes: 25,
        week_minutes: 40,
        daily_goal_minutes: 30,
        weekly_goal_minutes: 120,
        daily_goal_met: false,
        weekly_goal_met: false,
      },
      error: null,
    });
    mockedClient.mockReturnValue({ ok: true, data: { rpc } } as never);

    const result = await recordStudyMinutes(5, 'study:test:0', 'lesson-1');

    expect(rpc).toHaveBeenCalledWith('record_study_session', {
      p_minutes: 5,
      p_operation_id: 'study:test:0',
      p_lesson_id: 'lesson-1',
    });
    expect(result).toEqual({
      todayMinutes: 25,
      weekMinutes: 40,
      dailyGoalMinutes: 30,
      weeklyGoalMinutes: 120,
      dailyGoalMet: false,
      weeklyGoalMet: false,
    });
  });

  it('returns null without a configured client and propagates RPC errors', async () => {
    mockedClient.mockReturnValue({ ok: false } as never);
    await expect(recordStudyMinutes(1, 'study:test:1')).resolves.toBeNull();

    mockedClient.mockReturnValue({
      ok: true,
      data: { rpc: jest.fn().mockResolvedValue({ data: null, error: new Error('boom') }) },
    } as never);
    await expect(recordStudyMinutes(1, 'study:test:2')).rejects.toThrow('boom');
  });

  it('aggregates study minutes by the account timezone day', async () => {
    const from = jest.fn((table: string) =>
      table === 'user_settings'
        ? queryChain({ data: { timezone: 'Europe/Istanbul' }, error: null })
        : queryChain({
            data: [
              { minutes: 10, occurred_at: new Date().toISOString() },
              { minutes: 5, occurred_at: new Date().toISOString() },
            ],
            error: null,
          }),
    );
    mockedClient.mockReturnValue({ ok: true, data: { from } } as never);

    const byDay = await getStudyMinutesByDay('user-1');
    expect(Object.values(byDay)).toEqual([15]);
  });

  it('derives today and weekly minutes from real session rows', async () => {
    const from = jest.fn((table: string) =>
      table === 'user_settings'
        ? queryChain({
            data: { timezone: 'Europe/Istanbul', daily_goal_minutes: 30, weekly_goal_minutes: 120 },
            error: null,
          })
        : queryChain({
            data: [{ minutes: 15, occurred_at: new Date().toISOString() }],
            error: null,
          }),
    );
    mockedClient.mockReturnValue({ ok: true, data: { from } } as never);

    const progress = await getStudyProgress('user-1');

    expect(progress.todayMinutes).toBe(15);
    expect(progress.weekMinutes).toBe(15);
    expect(progress.dailyGoalMinutes).toBe(30);
    expect(progress.weeklyGoalMinutes).toBe(120);
    expect(progress.dailyGoalMet).toBe(false);
  });
});
