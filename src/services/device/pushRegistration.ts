import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import type { DeviceTokenRegistration } from '@/contracts/models';
import { ensureNotificationChannels, getPermissionSnapshot } from '@/services/device/permissions';

const INSTALLATION_KEY = 'beun.push.installation_id.v1';

let cachedInstallationId: string | null = null;
let installationLookup: Promise<string | null> | undefined;
let registrationGeneration = 0;
let registrationWrite: Promise<void> | undefined;
let lastRegistered: {
  readonly accountId: string | null;
  readonly installationId: string;
  readonly token: string;
  readonly appVersion: string | null;
} | null = null;

export function __resetPushRegistrationStateForTests(): void {
  cachedInstallationId = null;
  installationLookup = undefined;
  registrationGeneration += 1;
  registrationWrite = undefined;
  lastRegistered = null;
}

function loadNotifications(): typeof import('expo-notifications') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-notifications');
}

function loadSecureStore(): typeof import('expo-secure-store') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-secure-store');
}

function loadCrypto(): typeof import('expo-crypto') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-crypto');
}

function isValidPushToken(token: string): boolean {
  return token.length >= 8 && token.length <= 4096;
}

async function readInstallationId(): Promise<string | null> {
  if (cachedInstallationId) return cachedInstallationId;
  try {
    if (Platform.OS === 'web') {
      cachedInstallationId = globalThis.localStorage?.getItem(INSTALLATION_KEY) ?? null;
      return cachedInstallationId;
    }
    const SecureStore = loadSecureStore();
    cachedInstallationId = await SecureStore.getItemAsync(INSTALLATION_KEY);
    return cachedInstallationId;
  } catch {
    return null;
  }
}

async function loadInstallationId(): Promise<string | null> {
  const existing = await readInstallationId();
  if (existing) return existing;
  try {
    const Crypto = loadCrypto();
    const next = Crypto.randomUUID();
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(INSTALLATION_KEY, next);
    } else {
      const SecureStore = loadSecureStore();
      await SecureStore.setItemAsync(INSTALLATION_KEY, next);
    }
    cachedInstallationId = next;
    return next;
  } catch {
    return null;
  }
}

export function getInstallationId(): Promise<string | null> {
  if (cachedInstallationId) return Promise.resolve(cachedInstallationId);
  installationLookup ??= loadInstallationId().finally(() => { installationLookup = undefined; });
  return installationLookup;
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
 * Minimal structural port for push registration. Keeping it structural avoids a
 * module-graph cycle through `AppServices` (auth repository → push → appServices).
 */
export interface PushRegistrationPort {
  readonly accountScope?: { getAccountId(): string | null; getEpoch?(): number } | null;
  readonly notifications: { unregisterDeviceToken(installationId: string): Promise<unknown> };
  registerPushToken(registration: DeviceTokenRegistration): Promise<void>;
}

/**
 * Registers the device only when the user has already granted notification
 * permission. It never prompts on startup. If permission was revoked in OS
 * settings after registration, it best-effort revokes the stale device token.
 */
export async function syncPushRegistration(services: PushRegistrationPort): Promise<PushSyncStatus> {
  if (Platform.OS === 'web') return 'unsupported';
  const scope = services.accountScope;
  const accountId = scope?.getAccountId() ?? null;
  const epoch = scope?.getEpoch?.();
  const generation = registrationGeneration;
  const isCurrent = () => generation === registrationGeneration &&
    (scope?.getAccountId() ?? null) === accountId && scope?.getEpoch?.() === epoch;
  if (scope && !accountId) return 'failed';
  const permission = await getPermissionSnapshot('notifications');
  if (!isCurrent()) return 'failed';
  if (permission.state !== 'GRANTED') {
    if (lastRegistered && lastRegistered.accountId === accountId) {
      const staleInstallationId = lastRegistered.installationId;
      lastRegistered = null;
      try {
        await services.notifications.unregisterDeviceToken(staleInstallationId);
      } catch {
        // Best-effort cleanup when OS notification permission is revoked.
      }
    }
    return 'permission_required';
  }
  const projectId = resolveExpoProjectId();
  if (!projectId) return 'not_configured';
  const installationId = await getInstallationId();
  if (!installationId) return 'failed';

  try {
    await ensureNotificationChannels();
    const Notifications = loadNotifications();
    const token = await Notifications.getExpoPushTokenAsync({ projectId });
    const tokenValue = typeof token?.data === 'string' ? token.data.trim() : '';
    if (!isValidPushToken(tokenValue)) {
      return 'failed';
    }
    const appVersion = Constants.expoConfig?.version ?? null;
    while (registrationWrite) await registrationWrite.catch(() => undefined);
    if (!isCurrent()) return 'failed';
    if (
      lastRegistered &&
      lastRegistered.accountId === accountId &&
      lastRegistered.installationId === installationId &&
      lastRegistered.token === tokenValue &&
      lastRegistered.appVersion === appVersion
    ) {
      return 'registered';
    }
    const write = services.registerPushToken({
      token: tokenValue,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      installationId,
      provider: 'expo',
      appVersion,
    });
    registrationWrite = write;
    try {
      await write;
    } finally {
      if (registrationWrite === write) registrationWrite = undefined;
    }
    if (!isCurrent()) return 'failed';
    lastRegistered = { accountId, installationId, token: tokenValue, appVersion };
    return 'registered';
  } catch {
    return 'failed';
  }
}

/** Best-effort revoke during logout while the JWT is still valid. */
export async function revokePushRegistration(
  client: SupabaseClient<Database>,
): Promise<void> {
  registrationGeneration += 1;
  lastRegistered = null;
  if (Platform.OS === 'web') return;
  if (registrationWrite) await registrationWrite.catch(() => undefined);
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

export function observePushTokenRotation(onRotate: () => void): () => void {
  if (Platform.OS === 'web') return () => undefined;
  try {
    const subscription = loadNotifications().addPushTokenListener(onRotate);
    return () => subscription?.remove();
  } catch {
    return () => undefined;
  }
}

export interface PushNavigationTarget {
  readonly href: string | null;
}

function extractRouteFromPayload(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  for (const key of ['href', 'screen_route', 'screenRoute']) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate;
    }
  }
  return null;
}

/**
 * Configures foreground presentation and tap handling. Returns a cleanup function.
 * The route is validated by the caller before navigation.
 */
export async function configurePushNotifications(
  onOpen: (target: PushNavigationTarget) => void,
): Promise<() => void> {
  if (Platform.OS === 'web') return () => undefined;
  let subscription: { remove(): void } | undefined;
  try {
    await ensureNotificationChannels();
    const Notifications = loadNotifications();
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    type Response = { actionIdentifier?: string; notification?: { request?: { identifier?: string; content?: { data?: unknown } } } };
    const duringStartup = new Set<string>();
    let loadingLastResponse = true;
    const responseKey = (response: Response | null) => {
      const id = response?.notification?.request?.identifier;
      return typeof id === 'string' && id ? JSON.stringify([id, response?.actionIdentifier ?? '']) : null;
    };
    const emit = (response: Response | null) => {
      const key = responseKey(response);
      if (loadingLastResponse && key && duringStartup.size < 64) duringStartup.add(key);
      const data = response?.notification?.request?.content?.data;
      onOpen({ href: extractRouteFromPayload(data) });
    };
    subscription = Notifications.addNotificationResponseReceivedListener(emit);
    const last = await Notifications.getLastNotificationResponseAsync();
    const lastKey = responseKey(last);
    if (last && (!lastKey || !duringStartup.has(lastKey))) emit(last);
    loadingLastResponse = false;
    duringStartup.clear();
    if (last) await Notifications.clearLastNotificationResponseAsync?.();
    return () => subscription?.remove();
  } catch {
    subscription?.remove();
    return () => undefined;
  }
}
