import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import type { AppServices } from '@/services/integration/appServices';
import { ensureNotificationChannels, getPermissionSnapshot } from '@/services/device/permissions';

const INSTALLATION_KEY = 'beun.push.installation_id.v1';

let cachedInstallationId: string | null = null;

async function readInstallationId(): Promise<string | null> {
  if (cachedInstallationId) return cachedInstallationId;
  try {
    if (Platform.OS === 'web') {
      cachedInstallationId = globalThis.localStorage?.getItem(INSTALLATION_KEY) ?? null;
      return cachedInstallationId;
    }
    const SecureStore = await import('expo-secure-store');
    cachedInstallationId = await SecureStore.getItemAsync(INSTALLATION_KEY);
    return cachedInstallationId;
  } catch {
    return null;
  }
}

export async function getInstallationId(): Promise<string | null> {
  const existing = await readInstallationId();
  if (existing) return existing;
  try {
    const Crypto = await import('expo-crypto');
    const next = Crypto.randomUUID();
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(INSTALLATION_KEY, next);
    } else {
      const SecureStore = await import('expo-secure-store');
      await SecureStore.setItemAsync(INSTALLATION_KEY, next);
    }
    cachedInstallationId = next;
    return next;
  } catch {
    return null;
  }
}

/** Project ID is required by Expo's push service; it is public configuration. */
export function resolveExpoProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as
    | { eas?: { projectId?: string }; expoProjectId?: string }
    | undefined;
  return (
    extra?.eas?.projectId ??
    extra?.expoProjectId ??
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim() ??
    null
  );
}

export type PushSyncStatus =
  | 'registered'
  | 'permission_required'
  | 'not_configured'
  | 'unsupported'
  | 'failed';

/**
 * Registers the device only when the user has already granted notification
 * permission. It never prompts on startup.
 */
export async function syncPushRegistration(services: AppServices): Promise<PushSyncStatus> {
  if (Platform.OS === 'web') return 'unsupported';
  const permission = await getPermissionSnapshot('notifications');
  if (permission.state !== 'GRANTED') return 'permission_required';
  const projectId = resolveExpoProjectId();
  if (!projectId) return 'not_configured';
  const installationId = await getInstallationId();
  if (!installationId) return 'failed';

  try {
    await ensureNotificationChannels();
    const Notifications = await import('expo-notifications');
    const token = await Notifications.getExpoPushTokenAsync({ projectId });
    await services.registerPushToken({
      token: token.data,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      installationId,
      provider: 'expo',
      appVersion: Constants.expoConfig?.version ?? null,
    });
    return 'registered';
  } catch {
    return 'failed';
  }
}

/** Best-effort revoke during logout while the JWT is still valid. */
export async function revokePushRegistration(
  client: SupabaseClient<Database>,
): Promise<void> {
  if (Platform.OS === 'web') return;
  const installationId = await getInstallationId();
  if (!installationId) return;
  try {
    await (
      client as unknown as {
        rpc(name: string, args?: Record<string, unknown>): PromiseLike<unknown>;
      }
    ).rpc('revoke_push_device', { p_installation_id: installationId });
  } catch {
    // Logout must not fail because notification revocation did.
  }
}

export interface PushNavigationTarget {
  readonly href: string | null;
}

/**
 * Configures foreground presentation and tap handling. Returns a cleanup function.
 * The route is validated by the caller before navigation.
 */
export async function configurePushNotifications(
  onOpen: (target: PushNavigationTarget) => void,
): Promise<() => void> {
  if (Platform.OS === 'web') return () => undefined;
  try {
    await ensureNotificationChannels();
    const Notifications = await import('expo-notifications');
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    const emit = (response: { notification?: { request?: { content?: { data?: unknown } } } } | null) => {
      const data = response?.notification?.request?.content?.data;
      const href =
        data && typeof data === 'object' && 'href' in data
          ? (data as { href?: unknown }).href
          : undefined;
      onOpen({ href: typeof href === 'string' ? href : null });
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(emit);
    const last = await Notifications.getLastNotificationResponseAsync();
    if (last) {
      emit(last);
      await Notifications.clearLastNotificationResponseAsync?.();
    }
    return () => subscription.remove();
  } catch {
    return () => undefined;
  }
}
