import { Platform } from 'react-native';
import {
  getThemePreferenceSync,
  persistThemePreference,
  readThemePreference,
  resetThemePreferenceCacheForTests,
} from '@/providers/themePreferenceStorage';

const THEME_KEY = 'beun.theme.preference.v1';

function installStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => data.clear(),
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size;
    },
  } as Storage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storage,
  });
  return data;
}

describe('theme preference device cache', () => {
  const originalPlatform = Platform.OS;

  beforeEach(() => {
    resetThemePreferenceCacheForTests();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    resetThemePreferenceCacheForTests();
  });

  it('returns the cached theme synchronously so the first paint is themed', () => {
    installStorage({ [THEME_KEY]: 'dark' });
    expect(getThemePreferenceSync()).toBe('dark');
  });

  it('persists a preference and exposes it to the next cold start', async () => {
    const data = installStorage();
    await persistThemePreference('dark');
    expect(data.get(THEME_KEY)).toBe('dark');
    expect(await readThemePreference()).toBe('dark');
  });

  it('ignores unknown or malformed stored values', () => {
    installStorage({ [THEME_KEY]: 'sepia' });
    expect(getThemePreferenceSync()).toBeNull();
  });

  it('keeps the in-memory cache when storage throws', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('storage blocked');
      },
    });
    await persistThemePreference('system');
    expect(getThemePreferenceSync()).toBe('system');
  });

  it('reads the persisted value on web without SecureStore', async () => {
    installStorage({ [THEME_KEY]: 'light' });
    expect(await readThemePreference()).toBe('light');
  });
});
