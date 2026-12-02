import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';

const READING_SCALE_KEY = 'beun.reading.scale.v1';

export const READING_SCALE_OPTIONS = [
  { value: 0.95, label: 'Küçük' },
  { value: 1, label: 'Normal' },
  { value: 1.15, label: 'Büyük' },
] as const;

export const DEFAULT_READING_SCALE = 1;

let cachedScale: number | null = null;

function clampScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_READING_SCALE;
  return Math.min(1.15, Math.max(0.95, value));
}

function readScaleSync(): number {
  if (cachedScale !== null) return cachedScale;
  try {
    const raw = typeof globalThis.localStorage === 'undefined'
      ? null
      : globalThis.localStorage.getItem(READING_SCALE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        cachedScale = clampScale(parsed);
        return cachedScale;
      }
    }
  } catch {
    // Unavailable storage falls back to the default scale.
  }
  return DEFAULT_READING_SCALE;
}

/** Device-level reading size preference shared by every lesson reader. */
export function useReadingScale(accountId: string | null | undefined) {
  const [scale, setScaleState] = useState<number>(() => readScaleSync());

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    void (async () => {
      let raw: string | null = null;
      if (Platform.OS === 'web') {
        try {
          raw = globalThis.localStorage?.getItem(`${READING_SCALE_KEY}:${accountId}`) ?? null;
        } catch {
          raw = null;
        }
      } else {
        try {
          const secureStore = await import('expo-secure-store');
          raw = await secureStore.getItemAsync(`${READING_SCALE_KEY}:${accountId}`);
        } catch {
          raw = null;
        }
      }
      if (cancelled || raw === null) return;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return;
      const next = clampScale(parsed);
      cachedScale = next;
      setScaleState(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  const setScale = useCallback((value: number) => {
    const next = clampScale(value);
    cachedScale = next;
    setScaleState(next);
    try {
      globalThis.localStorage?.setItem(READING_SCALE_KEY, String(next));
      if (accountId) globalThis.localStorage?.setItem(`${READING_SCALE_KEY}:${accountId}`, String(next));
    } catch {
      // Keep the in-memory scale for this session.
    }
    if (Platform.OS !== 'web' && accountId) {
      void (async () => {
        try {
          const secureStore = await import('expo-secure-store');
          await secureStore.setItemAsync(`${READING_SCALE_KEY}:${accountId}`, String(next));
        } catch {
          // Secure storage is best-effort; the in-memory value still applies.
        }
      })();
    }
  }, [accountId]);

  return { scale, setScale };
}
