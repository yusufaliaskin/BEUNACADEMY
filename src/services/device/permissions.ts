import { Linking, Platform } from 'react-native';
import { hasBiometrics } from '@/services/device/deviceCapabilities';

export type PermissionState =
  | 'UNKNOWN'
  | 'NOT_DETERMINED'
  | 'GRANTED'
  | 'DENIED'
  | 'BLOCKED'
  | 'RESTRICTED'
  | 'NOT_SUPPORTED'
  | 'PARTIALLY_GRANTED';

export type AppPermission = 'notifications' | 'photos' | 'biometrics';

export interface PermissionSnapshot {
  readonly key: AppPermission;
  readonly state: PermissionState;
  readonly canAskAgain: boolean;
}

interface ExpoPermissionResponse {
  readonly status?: string;
  readonly granted?: boolean;
  readonly canAskAgain?: boolean;
}

function mapExpoPermission(response: ExpoPermissionResponse): {
  state: PermissionState;
  canAskAgain: boolean;
} {
  const canAskAgain = response.canAskAgain !== false;
  switch (response.status) {
    case 'granted':
      return { state: 'GRANTED', canAskAgain };
    case 'limited':
    case 'partial':
      return { state: 'PARTIALLY_GRANTED', canAskAgain };
    case 'denied':
      return { state: canAskAgain ? 'DENIED' : 'BLOCKED', canAskAgain };
    case 'undetermined':
      return { state: 'NOT_DETERMINED', canAskAgain };
    default:
      return { state: 'UNKNOWN', canAskAgain };
  }
}

function loadNotifications(): typeof import('expo-notifications') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-notifications');
}

function loadImagePicker(): typeof import('expo-image-picker') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-image-picker');
}

function loadLocalAuthentication(): typeof import('expo-local-authentication') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-local-authentication');
}

async function readExpoPermission(
  key: 'notifications' | 'photos',
): Promise<ExpoPermissionResponse | null> {
  if (Platform.OS === 'web') return null;
  if (key === 'notifications') {
    return loadNotifications().getPermissionsAsync();
  }
  return loadImagePicker().getMediaLibraryPermissionsAsync();
}

export async function getPermissionSnapshot(key: AppPermission): Promise<PermissionSnapshot> {
  if (Platform.OS === 'web') {
    return { key, state: 'NOT_SUPPORTED', canAskAgain: false };
  }

  if (key === 'biometrics') {
    if (!hasBiometrics()) return { key, state: 'NOT_SUPPORTED', canAskAgain: false };
    try {
      const LocalAuthentication = loadLocalAuthentication();
      const hardware = await LocalAuthentication.hasHardwareAsync();
      if (!hardware) return { key, state: 'NOT_SUPPORTED', canAskAgain: false };
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      return enrolled
        ? { key, state: 'GRANTED', canAskAgain: true }
        : { key, state: 'DENIED', canAskAgain: true };
    } catch {
      return { key, state: 'UNKNOWN', canAskAgain: false };
    }
  }

  try {
    const response = await readExpoPermission(key);
    if (!response) return { key, state: 'NOT_SUPPORTED', canAskAgain: false };
    return { key, ...mapExpoPermission(response) };
  } catch {
    return { key, state: 'UNKNOWN', canAskAgain: false };
  }
}

/**
 * Requests a runtime permission only when the user asked for the feature.
 * Already-granted and blocked permissions are never re-prompted; for blocked
 * permissions the caller should offer system settings instead.
 */
export async function requestAppPermission(key: AppPermission): Promise<PermissionSnapshot> {
  if (Platform.OS === 'web') {
    return { key, state: 'NOT_SUPPORTED', canAskAgain: false };
  }
  if (key === 'biometrics') {
    return getPermissionSnapshot('biometrics');
  }

  const current = await getPermissionSnapshot(key);
  if (
    current.state === 'GRANTED' ||
    current.state === 'BLOCKED' ||
    current.state === 'RESTRICTED' ||
    current.state === 'NOT_SUPPORTED'
  ) {
    return current;
  }

  try {
    if (key === 'notifications') {
      const Notifications = loadNotifications();
      await ensureNotificationChannels();
      const response = await Notifications.requestPermissionsAsync();
      return { key, ...mapExpoPermission(response) };
    }
    const ImagePicker = loadImagePicker();
    const response = await ImagePicker.requestMediaLibraryPermissionsAsync();
    return { key, ...mapExpoPermission(response) };
  } catch {
    return { key, state: 'UNKNOWN', canAskAgain: false };
  }
}

export const NOTIFICATION_CHANNELS = [
  { id: 'announcements', name: 'Duyurular', importance: 'default' },
  { id: 'course-updates', name: 'Kurs güncellemeleri', importance: 'default' },
  { id: 'study-reminders', name: 'Eğitim hatırlatmaları', importance: 'default' },
  { id: 'support', name: 'Destek mesajları', importance: 'high' },
  { id: 'account-security', name: 'Hesap güvenliği', importance: 'high' },
] as const;

let channelsReady = false;

export function __resetNotificationChannelsCacheForTests(): void {
  channelsReady = false;
}

/** Creates the product notification channels once per process. */
export async function ensureNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android' || channelsReady) return;
  try {
    const Notifications = loadNotifications();
    const importance = {
      default: Notifications.AndroidImportance.DEFAULT,
      high: Notifications.AndroidImportance.HIGH,
    } as const;
    await Promise.all(
      NOTIFICATION_CHANNELS.map((channel) =>
        Notifications.setNotificationChannelAsync(channel.id, {
          name: channel.name,
          importance: importance[channel.importance],
          sound: 'default',
        }),
      ),
    );
    channelsReady = true;
  } catch {
    // Channel creation is best effort; the OS falls back to the default channel.
  }
}

export async function openAppSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    // Some launchers do not expose app settings.
  }
}
