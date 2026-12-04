import { Platform } from 'react-native';

const KEY = 'beun.update.preferences.v1';

export interface UpdatePreferences {
  readonly lastCheckedAt: number | null;
  readonly deferredVersionCode: number | null;
}

const EMPTY: UpdatePreferences = { lastCheckedAt: null, deferredVersionCode: null };

export async function readUpdatePreferences(): Promise<UpdatePreferences> {
  try {
    if (Platform.OS === 'web') {
      const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
      return raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY;
    }
    const SecureStore = await import('expo-secure-store');
    const raw = await SecureStore.getItemAsync(KEY);
    return raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export async function writeUpdatePreferences(update: Partial<UpdatePreferences>): Promise<void> {
  try {
    const current = await readUpdatePreferences();
    const next = JSON.stringify({ ...current, ...update });
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, next);
      return;
    }
    const SecureStore = await import('expo-secure-store');
    await SecureStore.setItemAsync(KEY, next);
  } catch {
    // Preferences are best-effort; the in-memory state keeps the session usable.
  }
}
