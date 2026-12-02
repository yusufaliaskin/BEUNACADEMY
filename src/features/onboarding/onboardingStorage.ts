import { Platform } from 'react-native';

const ONBOARDING_KEY = 'beun.onboarding.completed.v1';

let cachedCompleted: boolean | null = null;

function webStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

/** Synchronous best-effort read used by the splash router to avoid a login flash. */
export function getOnboardingCompletedSync(): boolean {
  if (cachedCompleted !== null) return cachedCompleted;
  try {
    if (webStorage()?.getItem(ONBOARDING_KEY) === '1') {
      cachedCompleted = true;
      return true;
    }
  } catch {
    // Ignore unavailable storage.
  }
  return false;
}

/** Reads the persisted onboarding flag; native uses secure storage when available. */
export async function readOnboardingCompleted(): Promise<boolean> {
  if (getOnboardingCompletedSync()) return true;
  if (Platform.OS === 'web') return false;
  try {
    const secureStore = await import('expo-secure-store');
    const value = await secureStore.getItemAsync(ONBOARDING_KEY);
    if (value === '1') cachedCompleted = true;
    return value === '1';
  } catch {
    return false;
  }
}

/** Persists onboarding completion for this device. */
export async function markOnboardingCompleted(): Promise<void> {
  cachedCompleted = true;
  try {
    webStorage()?.setItem(ONBOARDING_KEY, '1');
  } catch {
    // Keep the in-memory flag for this session.
  }
  if (Platform.OS === 'web') return;
  try {
    const secureStore = await import('expo-secure-store');
    await secureStore.setItemAsync(ONBOARDING_KEY, '1');
  } catch {
    // The in-memory flag still prevents a loop in the current session.
  }
}