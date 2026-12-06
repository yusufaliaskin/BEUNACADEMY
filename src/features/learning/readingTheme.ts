export type ReadingThemePreference = 'system' | 'light' | 'dark' | 'sepia';
export type ResolvedReadingMode = 'light' | 'dark' | 'sepia';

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
