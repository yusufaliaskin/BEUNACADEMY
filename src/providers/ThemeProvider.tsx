import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Platform, useColorScheme } from 'react-native';
import type { ThemePreference } from '@/contracts';
import { getThemeColors, type ThemeColors } from '@/design-system/tokens';

export interface ThemeContextValue {
  readonly themePreference: ThemePreference;
  readonly resolvedMode: 'light' | 'dark';
  readonly highContrast: boolean;
  readonly reduceMotion: boolean;
  readonly userReduceMotion: boolean;
  readonly reduceTransparency: boolean;
  readonly liquidGlassMode: 'full' | 'reduced' | 'flat';
  readonly fontScale: number;
  readonly hapticsEnabled: boolean;
  readonly isThemeReady: boolean;
  readonly colors: ThemeColors;
  readonly setThemePreference: (preference: ThemePreference) => void;
  readonly setHighContrast: (enabled: boolean) => void;
  readonly setReduceMotion: (enabled: boolean) => void;
  readonly setReduceTransparency: (enabled: boolean) => void;
  readonly setLiquidGlassMode: (mode: 'full' | 'reduced' | 'flat') => void;
  readonly setFontScale: (scale: number) => void;
  readonly setHapticsEnabled: (enabled: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: React.ReactNode;
  initialPreference?: ThemePreference;
  initialHighContrast?: boolean;
  initialReduceMotion?: boolean;
  initialReduceTransparency?: boolean;
  initialLiquidGlassMode?: 'full' | 'reduced' | 'flat';
  initialFontScale?: number;
  initialHapticsEnabled?: boolean;
  /** Reading-mode color overrides (e.g. sepia) merged over the resolved palette. */
  colorOverrides?: Partial<ThemeColors>;
  /** Keeps the native splash up until the cached theme has been read. */
  initialReady?: boolean;
}

export function ThemeProvider({
  children,
  initialPreference = 'system',
  initialHighContrast = false,
  initialReduceMotion = false,
  initialReduceTransparency = false,
  initialLiquidGlassMode = 'full',
  initialFontScale = 1,
  initialHapticsEnabled = true,
  colorOverrides,
  initialReady = true,
}: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [themePreference, setThemePreference] = useState<ThemePreference>(initialPreference);
  const [highContrast, setHighContrast] = useState<boolean>(initialHighContrast);
  const [userReduceMotion, setReduceMotion] = useState<boolean>(initialReduceMotion);
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);
  const reduceMotion = userReduceMotion || systemReduceMotion;
  const [reduceTransparency, setReduceTransparency] = useState<boolean>(initialReduceTransparency);
  const [liquidGlassMode, setLiquidGlassModeState] = useState<'full' | 'reduced' | 'flat'>(initialLiquidGlassMode);
  const [fontScale, setFontScaleState] = useState<number>(initialFontScale);
  const [hapticsEnabled, setHapticsEnabled] = useState<boolean>(initialHapticsEnabled);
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

  const colors = useMemo(() => {
    const base = getThemeColors(resolvedMode, highContrast);
    if (!colorOverrides) return base;
    return {
      ...base,
      ...colorOverrides,
      text: { ...base.text, ...(colorOverrides.text ?? {}) },
      surface: colorOverrides.surface ?? base.surface,
      canvas: colorOverrides.canvas ?? base.canvas,
      border: { ...base.border, ...(colorOverrides.border ?? {}) },
    } as ThemeColors;
  }, [resolvedMode, highContrast, colorOverrides]);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined' && document.body) {
      document.body.style.backgroundColor = colors.canvas;
    }
  }, [colors.canvas]);

  const handleSetPreference = useCallback((preference: ThemePreference) => {
    setThemePreference(preference);
  }, []);

  const setLiquidGlassMode = useCallback((mode: 'full' | 'reduced' | 'flat') => {
    setLiquidGlassModeState(mode);
  }, []);

  const setFontScale = useCallback((scale: number) => {
    const clamped = Math.min(1.3, Math.max(0.9, Number.isFinite(scale) ? scale : 1));
    setFontScaleState(clamped);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themePreference,
      resolvedMode,
      highContrast,
      reduceMotion,
      userReduceMotion,
      reduceTransparency,
      liquidGlassMode,
      fontScale,
      hapticsEnabled,
      isThemeReady,
      colors,
      setThemePreference: handleSetPreference,
      setHighContrast,
      setReduceMotion,
      setReduceTransparency,
      setLiquidGlassMode,
      setFontScale,
      setHapticsEnabled,
    }),
    [
      themePreference,
      resolvedMode,
      highContrast,
      reduceMotion,
      userReduceMotion,
      reduceTransparency,
      liquidGlassMode,
      fontScale,
      hapticsEnabled,
      isThemeReady,
      colors,
      handleSetPreference,
      setLiquidGlassMode,
      setFontScale,
      setHapticsEnabled,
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
    liquidGlassMode: 'full',
    fontScale: 1,
    hapticsEnabled: true,
    isThemeReady: true,
    colors: getThemeColors('light', false),
    setThemePreference: () => {},
    setHighContrast: () => {},
    setReduceMotion: () => {},
    setReduceTransparency: () => {},
    setLiquidGlassMode: () => {},
    setFontScale: () => {},
    setHapticsEnabled: () => {},
  };
}
