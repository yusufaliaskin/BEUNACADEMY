import type { ViewStyle } from 'react-native';

export type ElevationLevel = 'none' | 'subtle' | 'card' | 'glass' | 'elevated';

export type ElevationStyle = Pick<
  ViewStyle,
  'shadowColor' | 'shadowOffset' | 'shadowOpacity' | 'shadowRadius' | 'elevation'
>;

/**
 * Apple-grade minimal elevation scale.
 * Pairs with hairline borders instead of heavy or muddy drop shadows.
 */
export const ELEVATION: Record<ElevationLevel, ElevationStyle> = {
  none: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  subtle: {
    shadowColor: '#0B0F17',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  card: {
    shadowColor: '#0B0F17',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  glass: {
    shadowColor: '#0B0F17',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 3,
  },
  elevated: {
    shadowColor: '#0B0F17',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 4,
  },
};

/**
 * Returns a mode-calibrated elevation style. In dark mode, relies more heavily on
 * surface tonal contrast and hairline borders rather than dark halos.
 */
export function getElevationStyle(
  level: ElevationLevel,
  mode: 'light' | 'dark' = 'light',
): ElevationStyle {
  const base = ELEVATION[level];
  if (mode === 'light' || level === 'none') {
    return base;
  }
  return {
    ...base,
    shadowColor: '#000000',
    shadowOpacity: Math.min(0.24, (base.shadowOpacity ?? 0) * 1.6),
    elevation: Math.max(0, (base.elevation ?? 0) - 1),
  };
}

export const Z_INDEX = {
  base: 0,
  sticky: 10,
  floatingNav: 20,
  banner: 30,
  modal: 40,
  sheet: 50,
  toast: 60,
} as const;
