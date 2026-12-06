import { useLayoutEffect, useRef } from 'react';
import { usePreferences } from '@/features/profile/hooks/useProfile';
import { useAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { persistThemePreference } from '@/providers/themePreferenceStorage';

/**
 * Applies the saved account theme (light/dark/system) on boot and after account switches.
 *
 * Account-isolation semantics: a saved theme belongs to one account only. When the account
 * changes, the previous account's theme is dropped immediately and the app returns to the
 * `'system'` default until the new account's preference arrives. A saved preference that is
 * already known always wins over the neutral reset.
 */
export function ThemePreferenceBridge() {
  const { session } = useAuthGate();
  const accountId = session?.user.id ?? null;
  const { profile } = useAppServices();
  const { setThemePreference, setHighContrast, setReduceTransparency, setLiquidGlassMode, setFontScale, setHapticsEnabled } = useTheme();
  const preferences = usePreferences(profile, accountId);
  const savedPreference = preferences.data?.themePreference;
  const savedHighContrast = preferences.data?.highContrast;
  const savedReduceTransparency = preferences.data?.reduceTransparency;
  const savedGlassMode = preferences.data?.liquidGlassMode;
  const savedFontScale = preferences.data?.fontScale;
  const savedHaptics = preferences.data?.hapticsEnabled;

  // `undefined` = account not observed yet, so the first boot keeps provider defaults.
  const previousAccountId = useRef<string | null | undefined>(undefined);

  // Declared before the saved-preference effect, so in the same commit the saved value is
  // applied last (reset → saved apply) and a known preference can never be overwritten.
  useLayoutEffect(() => {
    const previous = previousAccountId.current;
    previousAccountId.current = accountId;
    // No account change (or first observation on boot) → no reset, keep the neutral default.
    if (previous === undefined || previous === accountId) return;
    // Login (anonymous → account): keep the theme painted by the auth screens until the
    // account's saved preference arrives. Resetting here flipped a dark Login to the
    // system-light Home for one paint (visible flash) before the saved value applied.
    if (previous === null && accountId !== null) return;

    // Account switch or logout: drop the previous account's theme immediately.
    // 'system' resolves through ThemeProvider's existing system-scheme handling.
    setThemePreference('system');
    setHighContrast(false);
    setReduceTransparency(false);
    setLiquidGlassMode('full');
    setFontScale(1);
  }, [accountId, setThemePreference, setHighContrast, setReduceTransparency, setLiquidGlassMode, setFontScale]);

  useLayoutEffect(() => {
    if (!accountId) return;
    if (savedHighContrast !== undefined) setHighContrast(savedHighContrast);
    if (savedReduceTransparency !== undefined) setReduceTransparency(savedReduceTransparency);
    if (savedGlassMode) setLiquidGlassMode(savedGlassMode);
    if (savedFontScale !== undefined) setFontScale(Number(savedFontScale));
    if (savedHaptics !== undefined) setHapticsEnabled(savedHaptics);
  }, [accountId, savedHighContrast, savedReduceTransparency, savedGlassMode, savedFontScale, savedHaptics, setHighContrast, setReduceTransparency, setLiquidGlassMode, setFontScale, setHapticsEnabled]);

  useLayoutEffect(() => {
    if (!accountId || !savedPreference) return;
    setThemePreference(savedPreference);
    // Mirror the account preference on-device so the next cold start paints the right mode.
    void persistThemePreference(savedPreference);
  }, [accountId, savedPreference, setThemePreference]);

  return null;
}
