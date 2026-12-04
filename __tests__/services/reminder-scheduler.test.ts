import { requireOptionalNativeModule } from 'expo-modules-core';
import { syncReminderSchedule } from '@/services/device/reminderScheduler';

jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: jest.fn(),
}));

const mockedProbe = requireOptionalNativeModule as jest.MockedFunction<typeof requireOptionalNativeModule>;

describe('reminder scheduler capability guard', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  it('reports unsupported without the native scheduler module and does not import notifications', async () => {
    mockedProbe.mockReturnValue(null);
    const status = await syncReminderSchedule({
      accountId: 'user-1',
      enabled: true,
      time: '20:00',
      days: [1, 3, 5],
    });
    expect(status).toBe('unsupported');
    expect(mockedProbe).toHaveBeenCalledWith('ExpoNotificationScheduler');
  });
});
