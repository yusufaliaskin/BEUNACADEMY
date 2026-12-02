import { Platform } from 'react-native';
import type { ThemePreference } from '@/contracts';

const THEME_KEY = 'beun.theme.preference.v1';
const VALID_PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system'];

let cachedPreference: ThemePreference | null | undefined;

function webStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function normalize(value: string | null | undefined): ThemePreference | null {
  return value && (VALID_PREFERENCES as readonly string[]).includes(value)
    ? (value as ThemePreference)
    : null;
}

/**
 * Last applied theme for this device. Mirrors the account preference so the first
 * paint after a cold start uses the same mode instead of flashing light.
 */
export function getThemePreferenceSync(): ThemePreference | null {
  if (cachedPreference !== undefined) return cachedPreference;
  try {
    const stored = normalize(webStorage()?.getItem(THEME_KEY));
    cachedPreference = stored;
    return stored;
  } catch {
    return null;
  }
}

/** Reads the cached theme; native uses SecureStore because AsyncStorage is not a dependency. */
export async function readThemePreference(): Promise<ThemePreference | null> {
  const sync = getThemePreferenceSync();
  if (sync) return sync;
  if (Platform.OS === 'web') return sync;
  try {
    const secureStore = await import('expo-secure-store');
    const stored = normalize(await secureStore.getItemAsync(THEME_KEY));
    cachedPreference = stored;
    return stored;
  } catch {
    return null;
  }
}

export async function persistThemePreference(preference: ThemePreference): Promise<void> {
  cachedPreference = preference;
  try {
    webStorage()?.setItem(THEME_KEY, preference);
  } catch {
    // The in-memory cache still prevents a flash for this session.
  }
  if (Platform.OS === 'web') return;
  try {
    const secureStore = await import('expo-secure-store');
    await secureStore.setItemAsync(THEME_KEY, preference);
  } catch {
    // The in-memory cache still prevents a flash for this session.
  }
}

/** Test-only reset of the module-level cache. */
export function resetThemePreferenceCacheForTests(): void {
  cachedPreference = undefined;
}
