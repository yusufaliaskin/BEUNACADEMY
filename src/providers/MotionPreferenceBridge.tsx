import { useLayoutEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';
import { usePreferences } from '@/features/profile/hooks/useProfile';
import { useAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';

/**
 * Resolves the platform Reduce Motion setting. Falls back to `false` (neutral) when the
 * AccessibilityInfo API is unavailable, as it is on web and in the Jest environment.
 */
async function readSystemReduceMotion(): Promise<boolean> {
  try {
    const enabled = await AccessibilityInfo.isReduceMotionEnabled?.();
    return enabled === true;
  } catch {
    return false;
  }
}

/**
 * Applies the current account's saved Reduce Motion preference to all app screens.
 *
 * Account-isolation semantics: a saved preference belongs to one account only. When the
 * account changes, the previous account's value is dropped immediately and the app falls
 * back to the system setting until the new account's preference arrives. A late system
 * read never overwrites a saved preference that already won.
 */
export function MotionPreferenceBridge() {
  const { session } = useAuthGate();
  const accountId = session?.user.id ?? null;
  const { profile } = useAppServices();
  const { setReduceMotion } = useTheme();
  const preferences = usePreferences(profile, accountId);
  const savedReduceMotion = preferences.data?.reduceMotion;

  // `undefined` = account not observed yet, so the first boot keeps provider defaults.
  const previousAccountId = useRef<string | null | undefined>(undefined);
  // Token of the in-flight system reset; cleared as soon as a saved preference applies.
  const pendingSystemReset = useRef<number | null>(null);
  const resetToken = useRef(0);

  // Runs before the saved-preference effect below, so a reset can never win over a known value.
  useLayoutEffect(() => {
    const previous = previousAccountId.current;
    previousAccountId.current = accountId;
    // No account change (or first observation on boot) → no reset, keep the neutral default.
    if (previous === undefined || previous === accountId) return;

    const token = ++resetToken.current;
    pendingSystemReset.current = token;
    let cancelled = false;

    void (async () => {
      const systemReduceMotion = await readSystemReduceMotion();
      // Guard: unmounted, account changed again, or a saved preference already applied.
      if (cancelled || pendingSystemReset.current !== token) return;
      pendingSystemReset.current = null;
      setReduceMotion(systemReduceMotion);
    })();

    return () => {
      cancelled = true;
    };
  }, [accountId, setReduceMotion]);

  useLayoutEffect(() => {
    if (!accountId || savedReduceMotion === undefined) return;
    // The account's own saved value always wins over a pending system reset.
    pendingSystemReset.current = null;
    setReduceMotion(savedReduceMotion);
  }, [accountId, savedReduceMotion, setReduceMotion]);

  return null;
}
