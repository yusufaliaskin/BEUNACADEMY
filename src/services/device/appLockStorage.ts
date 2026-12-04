import { Platform } from 'react-native';

const KEY = 'beun.applock.v1';

export interface AppLockSettings {
  readonly enabled: boolean;
  readonly timeoutSeconds: number;
  readonly lastActiveAt: number | null;
}

const DEFAULT: AppLockSettings = { enabled: false, timeoutSeconds: 60, lastActiveAt: null };

const listeners = new Set<(settings: AppLockSettings) => void>();

export function subscribeAppLockSettings(listener: (settings: AppLockSettings) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function readAppLockSettings(): Promise<AppLockSettings> {
  try {
    if (Platform.OS === 'web') {
      const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
      return raw ? { ...DEFAULT, ...JSON.parse(raw) } : DEFAULT;
    }
    const SecureStore = await import('expo-secure-store');
    const raw = await SecureStore.getItemAsync(KEY);
    return raw ? { ...DEFAULT, ...JSON.parse(raw) } : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export async function writeAppLockSettings(update: Partial<AppLockSettings>): Promise<AppLockSettings> {
  const current = await readAppLockSettings();
  const next = { ...current, ...update };
  try {
    const raw = JSON.stringify(next);
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, raw);
    } else {
      const SecureStore = await import('expo-secure-store');
      await SecureStore.setItemAsync(KEY, raw);
    }
  } catch {
    // Local-only preference; in-memory state still applies.
  }
  listeners.forEach((listener) => listener(next));
  return next;
}
