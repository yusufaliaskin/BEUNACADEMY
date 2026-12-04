import { useEffect, useLayoutEffect, useRef } from 'react';
import { usePreferences } from '@/features/profile/hooks/useProfile';
import { useAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import {
  getStoredLanguageSync,
  readStoredLanguage,
  setLanguage,
  type AppLanguage,
} from '@/localization/languageStore';

function normalize(value: string | null | undefined): AppLanguage | null {
  return value === 'tr' || value === 'en' ? value : null;
}

/**
 * Applies the saved account language and mirrors it on-device. Guests keep the
 * device language; switching accounts resets to the stored device language
 * before the new account's preference is applied.
 */
export function LanguagePreferenceBridge() {
  const { session } = useAuthGate();
  const accountId = session?.user.id ?? null;
  const { profile } = useAppServices();
  const preferences = usePreferences(profile, accountId);
  const savedLanguage = normalize(preferences.data?.language);
  const previousAccountId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void readStoredLanguage().then((stored) => {
      if (active && stored) void setLanguage(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  useLayoutEffect(() => {
    const previous = previousAccountId.current;
    previousAccountId.current = accountId;
    if (previous === undefined || previous === accountId) return;
    void setLanguage(getStoredLanguageSync() ?? 'tr');
  }, [accountId]);

  useLayoutEffect(() => {
    if (!accountId || !savedLanguage) return;
    void setLanguage(savedLanguage);
  }, [accountId, savedLanguage]);

  return null;
}
