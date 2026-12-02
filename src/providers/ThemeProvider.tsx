import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';
import type { ThemePreference } from '@/contracts';
import { getThemeColors, type ThemeColors } from '@/design-system/tokens';

export interface ThemeContextValue {
  readonly themePreference: ThemePreference;
  readonly resolvedMode: 'light' | 'dark';
  readonly highContrast: boolean;
  readonly reduceMotion: boolean;
  readonly userReduceMotion: boolean;
  readonly reduceTransparency: boolean;
  readonly isThemeReady: boolean;
  readonly colors: ThemeColors;
  readonly setThemePreference: (preference: ThemePreference) => void;
  readonly setHighContrast: (enabled: boolean) => void;
  readonly setReduceMotion: (enabled: boolean) => void;
  readonly setReduceTransparency: (enabled: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: React.ReactNode;
  initialPreference?: ThemePreference;
  initialHighContrast?: boolean;
  initialReduceMotion?: boolean;
  initialReduceTransparency?: boolean;
  /** Keeps the native splash up until the cached theme has been read. */
  initialReady?: boolean;
}

export function ThemeProvider({
  children,
  initialPreference = 'light',
  initialHighContrast = false,
  initialReduceMotion = false,
  initialReduceTransparency = false,
  initialReady = true,
}: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [themePreference, setThemePreference] = useState<ThemePreference>(initialPreference);
  const [highContrast, setHighContrast] = useState<boolean>(initialHighContrast);
  const [userReduceMotion, setReduceMotion] = useState<boolean>(initialReduceMotion);
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);
  const reduceMotion = userReduceMotion || systemReduceMotion;
  const [reduceTransparency, setReduceTransparency] = useState<boolean>(initialReduceTransparency);
  const isThemeReady = initialReady;

  useEffect(() => {
    let mounted = true;

    async function syncAccessibilityFlags() {
      try {
        const [motionEnabled, transparencyEnabled] = await Promise.all([
          AccessibilityInfo.isReduceMotionEnabled?.() ?? Promise.resolve(false),
          AccessibilityInfo.isReduceTransparencyEnabled?.() ?? Promise.resolve(false),
        ]);
        if (!mounted) return;
        setSystemReduceMotion(motionEnabled);
        if (!initialReduceTransparency && transparencyEnabled) setReduceTransparency(true);
      } catch {
        // Keep safe defaults if AccessibilityInfo is unavailable in test/web environments
      }
    }

    void syncAccessibilityFlags();

    const motionSub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      setSystemReduceMotion(enabled);
    });
    const transparencySub = AccessibilityInfo.addEventListener?.(
      'reduceTransparencyChanged',
      (enabled) => {
        setReduceTransparency(enabled);
      },
    );

    return () => {
      mounted = false;
      motionSub?.remove?.();
      transparencySub?.remove?.();
    };
  }, [initialReduceMotion, initialReduceTransparency]);

  const resolvedMode: 'light' | 'dark' =
    themePreference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : themePreference;

  const colors = useMemo(
    () => getThemeColors(resolvedMode, highContrast),
    [resolvedMode, highContrast],
  );

  const handleSetPreference = useCallback((preference: ThemePreference) => {
    setThemePreference(preference);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themePreference,
      resolvedMode,
      highContrast,
      reduceMotion,
      userReduceMotion,
      reduceTransparency,
      isThemeReady,
      colors,
      setThemePreference: handleSetPreference,
      setHighContrast,
      setReduceMotion,
      setReduceTransparency,
    }),
    [
      themePreference,
      resolvedMode,
      highContrast,
      reduceMotion,
      userReduceMotion,
      reduceTransparency,
      isThemeReady,
      colors,
      handleSetPreference,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Returns the active ThemeContextValue. Falls back to light theme tokens if used outside ThemeProvider in isolated tests.
 */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx) return ctx;
  return {
    themePreference: 'light',
    resolvedMode: 'light',
    highContrast: false,
    reduceMotion: false,
    userReduceMotion: false,
    reduceTransparency: false,
    isThemeReady: true,
    colors: getThemeColors('light', false),
    setThemePreference: () => {},
    setHighContrast: () => {},
    setReduceMotion: () => {},
    setReduceTransparency: () => {},
  };
}
