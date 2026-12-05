import React from 'react';
import { StyleSheet } from 'react-native';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import { useRouter } from 'expo-router';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { BrandLogo, Card, Header, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

function resolveDataMode(appServices: ReturnType<typeof useOptionalAppServices>): string {
  if (!appServices) return 'Yapılandırılmamış';
  return appServices.publicCatalog ? 'Bulut Supabase' : 'Yapılandırılmamış';
}

export function AboutScreen() {
  const router = useRouter();
  const appServices = useOptionalAppServices();
  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '1.0.0';
  const build = Application.nativeBuildVersion ?? Constants.expoConfig?.android?.versionCode ?? null;

  return (
    <Screen scroll contentStyle={styles.container} testID="about-screen">
      <Header title="Uygulama Hakkında" showBack onBack={() => router.back()} />

      <Card style={styles.card}>
        <BrandLogo variant="crest" size={64} />
        <Text variant="pageTitle">Beün Academy</Text>
        <Text variant="body" tone="secondary">
          Zonguldak Bülent Ecevit Üniversitesi için ücretsiz eğitim uygulaması.
        </Text>
        <Text variant="caption" tone="secondary">Uygulama sürümü {version}{build ? ` (${build})` : ''}</Text>
        <Text variant="caption" tone="secondary">Geliştirme fazı: V12.4 (yayımlanmış production sürüm değildir)</Text>
        <Text variant="caption" tone="secondary">Veri kaynağı: {resolveDataMode(appServices)}</Text>
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Kapsam</Text>
        <Text variant="body" tone="secondary">
          Eğitim keşfi, kurs kaydı, yazılı ve video dersler, sınavlar, ilerleme takibi ve
          kaydedilenler. Reklam, ödeme, indirme ve oyunlaştırma yoktur.
        </Text>
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Geliştirme Geçmişi</Text>
        <Text variant="caption" tone="muted">Aşağıdaki fazlar geliştirme kayıtlarıdır; mağaza production release’i değildir.</Text>
        <Text variant="label">V12.4 — Bağımsız görsel denetim düzeltmeleri</Text>
        <Text variant="body" tone="secondary">
          Gerçek tamamlanma durumu, öğrenci ana sayfa durumları, kategori/önizleme,
          değerlendirme geçmişi, ders okuyucu ve ayarlar yapısı düzeltildi.
        </Text>
        <Text variant="label">V12.3 — Görsel teslimat</Text>
        <Text variant="body" tone="secondary">
          Tüm ekranlar için light/dark ve responsive kanıtlar, animasyon kayıtları ve
          güvenli inceleme paketleri hazırlandı.
        </Text>
        <Text variant="label">V12.2 — Gerçek hesap doğrulaması</Text>
        <Text variant="body" tone="secondary">
          Öğrenci ve yönetici E2E, içerik blokları, cevap güvenliği ve canlı Supabase
          doğrulamaları tamamlandı.
        </Text>
        <Text variant="label">V11.4–V11.5 — Hesap güvenliği ve kişiselleştirme</Text>
        <Text variant="body" tone="secondary">
          İki aşamalı doğrulama, e-posta/parola değiştirme, diğer oturumları kapatma,
          okuma tercihleri ve Türkçe/İngilizce arayüz eklendi.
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
  card: {
    gap: SPACING.md,
  },
});
