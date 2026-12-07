import type { ThemeColors } from '@/design-system/tokens';

export type ReadingThemePreference = 'system' | 'light' | 'dark' | 'sepia';
export type ResolvedReadingMode = 'light' | 'dark' | 'sepia';

/**
 * Semantic Sepia reading surface palette.
 * Calibrated for WCAG AA/AAA readability across long-form academic content:
 * primary ink (#362817) on canvas (#F5EEDB) > 11:1, secondary (#5C4934) > 6.9:1,
 * muted (#6B5740) > 5.4:1.
 */
export const SEPIA_READING_PALETTE: Partial<ThemeColors> = {
  canvas: '#F5EEDB',
  background: '#F5EEDB',
  surface: '#FCF7E9',
  surfaceElevated: '#FFFBF0',
  surfaceMuted: '#ECE1C6',
  text: {
    primary: '#362817',
    secondary: '#5C4934',
    tertiary: '#6B5740',
    muted: '#6B5740',
    inverse: '#FFFFFF',
  },
  border: {
    hairline: '#DDD0B3',
    subtle: '#DDD0B3',
    strong: '#C2B08C',
  },
  divider: '#DDD0B3',
  separator: '#DDD0B3',
};

/** `system` must follow the actually resolved app mode, never a hard-coded light default. */
export function resolveReadingMode(
  preference: ReadingThemePreference,
  resolvedAppMode: 'light' | 'dark',
): ResolvedReadingMode {
  return preference === 'system' ? resolvedAppMode : preference;
}

export function readingProviderPreference(mode: ResolvedReadingMode): 'light' | 'dark' {
  return mode === 'dark' ? 'dark' : 'light';
}
