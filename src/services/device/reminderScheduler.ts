import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import {
  ensureNotificationChannels,
  getPermissionSnapshot,
  requestAppPermission,
} from '@/services/device/permissions';

export type ReminderScheduleStatus = 'scheduled' | 'disabled' | 'unsupported' | 'denied' | 'failed';

interface ReminderScheduleInput {
  readonly accountId: string;
  readonly enabled: boolean;
  readonly time: string;
  readonly days: readonly number[];
}

const SCHEDULE_KEY = 'beun.reminders.scheduled.v1';
const NOTIFICATION_CHANNEL = 'study-reminders';

export function hasLocalNotifications(): boolean {
  return notificationsAvailable();
}

function notificationsAvailable(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return requireOptionalNativeModule('ExpoNotificationScheduler') !== null;
  } catch {
    return false;
  }
}

function storageKey(accountId: string): string {
  return `${SCHEDULE_KEY}:${accountId}`;
}

async function readScheduledIds(accountId: string): Promise<string[]> {
  try {
    if (Platform.OS === 'web') {
      const raw = globalThis.localStorage?.getItem(storageKey(accountId));
      return raw ? (JSON.parse(raw) as string[]) : [];
    }
    const secureStore = await import('expo-secure-store');
    const raw = await secureStore.getItemAsync(storageKey(accountId));
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

async function writeScheduledIds(accountId: string, ids: string[]): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(storageKey(accountId), JSON.stringify(ids));
      return;
    }
    const secureStore = await import('expo-secure-store');
    await secureStore.setItemAsync(storageKey(accountId), JSON.stringify(ids));
  } catch {
    // Scheduling state is best-effort; preferences remain saved on the account.
  }
}

async function loadNotifications() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-notifications') as typeof import('expo-notifications');
}

async function cancelAll(accountId: string): Promise<void> {
  const ids = await readScheduledIds(accountId);
  if (ids.length === 0) return;
  try {
    const Notifications = await loadNotifications();
    await Promise.all(ids.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined)));
  } catch {
    // The native module may have been removed from the build.
  }
  await writeScheduledIds(accountId, []);
}

/**
 * Schedules one weekly local notification per selected weekday. The preference
 * always saves to Supabase; device scheduling is skipped when the native
 * notifications module is absent from the current development client.
 */
export async function syncReminderSchedule({
  accountId,
  enabled,
  time,
  days,
}: ReminderScheduleInput): Promise<ReminderScheduleStatus> {
  if (!notificationsAvailable()) {
    await cancelAll(accountId);
    return 'unsupported';
  }

  const [hourText, minuteText] = time.split(':');
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return 'failed';
  }

  try {
    const Notifications = await loadNotifications();
    await cancelAll(accountId);
    if (!enabled || days.length === 0) return 'disabled';

    const current = await getPermissionSnapshot('notifications');
    let granted = current.state === 'GRANTED';
    if (!granted && current.state !== 'BLOCKED' && current.state !== 'RESTRICTED') {
      const requested = await requestAppPermission('notifications');
      granted = requested.state === 'GRANTED';
    }
    if (!granted) return 'denied';

    await ensureNotificationChannels();

    const selectedDays = [...new Set(days.filter((day) => day >= 1 && day <= 7))];
    const ids: string[] = [];
    for (const day of selectedDays) {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: 'BEÜN Academy',
          body: 'Öğrenmeye devam etme zamanı. Günlük hedefinizi tamamlayın.',
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday: day,
          hour,
          minute,
          channelId: NOTIFICATION_CHANNEL,
        },
      });
      ids.push(id);
    }
    await writeScheduledIds(accountId, ids);
    return 'scheduled';
  } catch {
    return 'failed';
  }
}
