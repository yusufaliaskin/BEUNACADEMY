import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import type { UserId } from '@/contracts/models';
import type { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { SupabaseProfileRepository as FallbackProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { usePreferences, useUpdatePreferences } from '@/features/profile/hooks/useProfile';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { Badge, Card, Divider, Header, ListRow, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { setLanguage, type AppLanguage } from '@/localization/languageStore';

export interface LanguageScreenProps {
  readonly profileRepo?: SupabaseProfileRepository;
  readonly accountId?: UserId | null;
}

const TURKISH = 'tr';
const ENGLISH = 'en';

export function LanguageScreen({ profileRepo, accountId: accountIdProp }: LanguageScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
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

  const select = (language: AppLanguage) => {
    if (!repo || !accountId || update.isPending || activeLanguage === language) return;
    update.mutate(
      { language },
      { onSuccess: () => void setLanguage(language) },
    );
  };

  return (
    <Screen scroll contentStyle={styles.container} testID="language-settings-screen">
      <Header title="Dil" showBack onBack={() => router.back()} />

      <Card style={styles.card}>
        <Text variant="caption" tone="secondary">
          Arayüz dili hesabınıza kaydedilir ve bu cihazda hatırlanır. Kurs içerikleri kendi
          özgün dilinde kalır.
        </Text>
        <ListRow
          title="Türkçe"
          subtitle="Uygulamanın tam çevrilmiş varsayılan dili"
          trailing={<Badge label={activeLanguage === TURKISH ? 'Etkin' : 'Seç'} tone={activeLanguage === TURKISH ? 'success' : 'neutral'} />}
          onPress={() => select(TURKISH)}
          disabled={!accountId || update.isPending}
          testID="language-option-tr"
        />
        <Divider />
        <ListRow
          title="English"
          subtitle="Tam çevrilmiş İngilizce arayüz"
          trailing={<Badge label={activeLanguage === ENGLISH ? 'Etkin' : 'Seç'} tone={activeLanguage === ENGLISH ? 'success' : 'neutral'} />}
          onPress={() => select(ENGLISH)}
          disabled={!accountId || update.isPending}
          testID="language-option-en"
        />
        {update.isError ? (
          <Text variant="caption" style={{ color: colors.danger }}>
            {update.error.safeMessage}
          </Text>
        ) : null}
        {update.isSuccess ? (
          <Text variant="caption" tone="secondary">Dil tercihi kaydedildi.</Text>
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
  },
  card: {
    gap: SPACING.md,
  },
});
