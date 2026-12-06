import { readingProviderPreference, resolveReadingMode } from '@/features/learning/readingTheme';

describe('reading theme resolution', () => {
  it('follows the resolved app mode for system', () => {
    expect(resolveReadingMode('system', 'dark')).toBe('dark');
    expect(resolveReadingMode('system', 'light')).toBe('light');
  });

  it('honors explicit light, dark and sepia choices', () => {
    expect(resolveReadingMode('light', 'dark')).toBe('light');
    expect(resolveReadingMode('dark', 'light')).toBe('dark');
    expect(resolveReadingMode('sepia', 'dark')).toBe('sepia');
  });

  it('maps modes to the nested provider preference', () => {
    expect(readingProviderPreference('dark')).toBe('dark');
    expect(readingProviderPreference('light')).toBe('light');
    expect(readingProviderPreference('sepia')).toBe('light');
  });
});
