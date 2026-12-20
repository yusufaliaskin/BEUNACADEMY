import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { Badge, BrandLogo, Card, Header, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { resolveInstalledVersion } from '@/features/updates/domain/installedVersion';
import { useTheme } from '@/providers/ThemeProvider';

export function AboutScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { name: version, code: build } = resolveInstalledVersion(
    Platform.OS, Application.nativeApplicationVersion, Application.nativeBuildVersion,
    Constants.expoConfig?.version ?? null, Constants.expoConfig?.android?.versionCode ?? null,
  );

  return (
    <Screen scroll contentStyle={styles.container} testID="about-screen">
      <Header title="Uygulama Hakkında" showBack onBack={() => safeBack(router, '/settings')} />

      <Card style={[styles.heroCard, { borderTopColor: colors.accent.brandHighlight, borderTopWidth: 3 }]}>
        <BrandLogo variant="crest" size={68} />
        <Text variant="pageTitle" align="center">BEÜN Academy</Text>
        <Text variant="body" tone="secondary" align="center">
          Zonguldak Bülent Ecevit Üniversitesi için ücretsiz eğitim uygulaması.
        </Text>
        <Badge
          label={`Uygulama sürümü ${version ?? 'Bilinmiyor'}${build !== null ? ` (${build})` : ''}`}
          tone="neutral"
        />
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Kapsam</Text>
        <Text variant="body" tone="secondary">
          Eğitim keşfi, kurs kaydı, yazılı ve video dersler, sınavlar, ilerleme takibi ve
          kaydedilenler. Reklam, ödeme, indirme ve oyunlaştırma yoktur.
        </Text>
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Açık Kaynak Lisansları</Text>
        <Text variant="body" tone="secondary">
          Expo — MIT · React Native — MIT · React — MIT · Supabase JS — MIT ·
          React Native Reanimated — MIT · React Native SVG — MIT · Zod — MIT ·
          React Query — MIT
        </Text>
        <Text variant="caption" tone="muted">
          Bu uygulama açık kaynak bileşenleri lisans koşullarına uygun olarak kullanır.
        </Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
  },
  heroCard: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.xl,
  },
  card: {
    gap: SPACING.md,
  },
});
