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

export interface LanguageScreenProps {
  readonly profileRepo?: SupabaseProfileRepository;
  readonly accountId?: UserId | null;
}

const TURKISH = 'tr';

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

  const selectTurkish = () => {
    if (!repo || !accountId || update.isPending) return;
    update.mutate({ language: TURKISH });
  };

  return (
    <Screen scroll contentStyle={styles.container} testID="language-settings-screen">
      <Header title="Dil" showBack onBack={() => router.back()} />

      <Card style={styles.card}>
        <Text variant="caption" tone="secondary">
          Yalnızca tam çevirisi tamamlanan diller etkinleştirilir. Diğer diller hazır olmadan
          arayüzde karma dil gösterilmez.
        </Text>
        <ListRow
          title="Türkçe"
          subtitle="Uygulamanın tam çevrilmiş varsayılan dili"
          trailing={<Badge label={activeLanguage === TURKISH ? 'Etkin' : 'Seç'} tone={activeLanguage === TURKISH ? 'success' : 'neutral'} />}
          onPress={selectTurkish}
          disabled={!accountId || update.isPending}
          testID="language-option-tr"
        />
        <Divider />
        <ListRow
          title="English"
          subtitle="Çeviri tamamlanmadı; etkinleştirilemez"
          trailing={<Badge label="Yakında" tone="neutral" />}
          disabled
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
