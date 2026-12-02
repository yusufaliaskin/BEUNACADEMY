import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { BrandLogo, Card, Header, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

function resolveDataMode(appServices: ReturnType<typeof useOptionalAppServices>): string {
  if (!appServices) return 'Yapılandırılmamış';
  if (appServices.localLearning) {
    return Platform.OS === 'web' ? 'Yerel SQLite (geliştirme web)' : 'Yerel SQLite (cihaz)';
  }
  return appServices.publicCatalog ? 'Bulut Supabase' : 'Yapılandırılmamış';
}

export function AboutScreen() {
  const router = useRouter();
  const appServices = useOptionalAppServices();
  const version = Constants.expoConfig?.version ?? '1.0.0';
  const build = Constants.expoConfig?.android?.versionCode ?? null;

  return (
    <Screen scroll contentStyle={styles.container} testID="about-screen">
      <Header title="Uygulama Hakkında" showBack onBack={() => router.back()} />

      <Card style={styles.card}>
        <BrandLogo variant="crest" size={64} />
        <Text variant="pageTitle">Beün Academy</Text>
        <Text variant="body" tone="secondary">
          Zonguldak Bülent Ecevit Üniversitesi için ücretsiz eğitim uygulaması.
        </Text>
        <Text variant="caption" tone="secondary">Sürüm {version}{build ? ` (${build})` : ''}</Text>
        <Text variant="caption" tone="secondary">Veri kaynağı: {resolveDataMode(appServices)}</Text>
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Kapsam</Text>
        <Text variant="body" tone="secondary">
          Eğitim keşfi, kurs kaydı, yazılı ve video dersler, sınavlar, ilerleme takibi ve
          kaydedilenler. Reklam, ödeme, indirme ve oyunlaştırma yoktur.
        </Text>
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
