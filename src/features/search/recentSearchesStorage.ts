import { Platform } from 'react-native';

const KEY_PREFIX = 'beun.search.recent.v1';
const MAX_ITEMS = 6;

function keyFor(scope: string): string {
  return `${KEY_PREFIX}:${scope}`;
}

function webStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function parse(raw: string | null): readonly string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string').slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

export function readRecentSearches(scope: string): readonly string[] {
  try {
    return parse(webStorage()?.getItem(keyFor(scope)) ?? null);
  } catch {
    return [];
  }
}

export async function loadRecentSearches(scope: string): Promise<readonly string[]> {
  const sync = readRecentSearches(scope);
  if (sync.length > 0 || Platform.OS === 'web') return sync;
  try {
    const secureStore = await import('expo-secure-store');
    return parse(await secureStore.getItemAsync(keyFor(scope)));
  } catch {
    return [];
  }
}

export function writeRecentSearches(scope: string, terms: readonly string[]): void {
  const payload = JSON.stringify(terms.slice(0, MAX_ITEMS));
  try {
    webStorage()?.setItem(keyFor(scope), payload);
  } catch {
    // Keep the in-memory list for this session.
  }
  if (Platform.OS === 'web') return;
  void (async () => {
    try {
      const secureStore = await import('expo-secure-store');
      await secureStore.setItemAsync(keyFor(scope), payload);
    } catch {
      // Best effort; the in-memory list still applies.
    }
  })();
}

export { MAX_ITEMS as MAX_RECENT_SEARCHES };
