import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { UserId } from '@/contracts/models';
import type { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { SupabaseProfileRepository as FallbackProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { usePreferences, useUpdatePreferences } from '@/features/profile/hooks/useProfile';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { Badge, Card, Divider, Header, ListRow, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { setLanguage, type AppLanguage } from '@/localization/languageStore';
import { useContentRevealMotion } from '@/design-system/motion';
import { SettingsIconBadge } from './SettingsIconBadge';

export interface LanguageScreenProps {
  readonly profileRepo?: SupabaseProfileRepository;
  readonly accountId?: UserId | null;
}

const TURKISH = 'tr';
const ENGLISH = 'en';

export function LanguageScreen({ profileRepo, accountId: accountIdProp }: LanguageScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);
  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new FallbackProfileRepository(),
    [profileRepo, appServices],
  );
  const preferencesQuery = usePreferences(repo, accountId);
  const update = useUpdatePreferences(repo, accountId);
  const activeLanguage = preferencesQuery.data?.language ?? TURKISH;
  const contentReveal = useContentRevealMotion();

  const select = (language: AppLanguage) => {
    if (!repo || !accountId || update.isPending || activeLanguage === language) return;
    update.mutate(
      { language },
      { onSuccess: () => void setLanguage(language) },
    );
  };

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="language-settings-screen">
      <Animated.View style={contentReveal.animatedStyle}>
      <Header title="Dil" showBack onBack={() => safeBack(router, '/settings')} />

      <Text variant="bodySmall" tone="secondary">
        Arayüz dili hesabınıza kaydedilir ve bu cihazda hatırlanır. Kurs içerikleri kendi
        özgün dilinde kalır.
      </Text>

      <Card style={styles.listCard}>
        <ListRow
          title="Türkçe"
          subtitle="Varsayılan arayüz dili"
          leading={<SettingsIconBadge name="globe-outline" tone={activeLanguage === TURKISH ? 'brand' : 'neutral'} />}
          trailing={<Badge label={activeLanguage === TURKISH ? 'Etkin' : 'Seç'} tone={activeLanguage === TURKISH ? 'success' : 'neutral'} />}
          onPress={() => select(TURKISH)}
          disabled={!accountId || update.isPending}
          testID="language-option-tr"
        />
        <Divider />
        <ListRow
          title="English"
          subtitle="İngilizce arayüz"
          leading={<SettingsIconBadge name="globe-outline" tone={activeLanguage === ENGLISH ? 'brand' : 'neutral'} />}
          trailing={<Badge label={activeLanguage === ENGLISH ? 'Etkin' : 'Seç'} tone={activeLanguage === ENGLISH ? 'success' : 'neutral'} />}
          onPress={() => select(ENGLISH)}
          disabled={!accountId || update.isPending}
          testID="language-option-en"
        />
      </Card>
      {update.isError ? (
        <Text variant="bodySmall" tone="danger" accessibilityRole="alert">
          {update.error.safeMessage}
        </Text>
      ) : null}
      {update.isSuccess ? (
        <Text variant="bodySmall" tone="success" accessibilityLiveRegion="polite">Dil tercihi kaydedildi.</Text>
      ) : null}
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  listCard: {
    paddingVertical: SPACING.xs,
    gap: 0,
  },
});
