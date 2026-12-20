import React from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { Button, Card, Header, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

/**
 * Honest legal/privacy state page. It states only verified data-handling facts and
 * explicitly marks institutional legal texts as pending instead of inventing them.
 */
export function LegalScreen() {
  const router = useRouter();

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="legal-screen">
      <Header title="Koşullar & Gizlilik" showBack onBack={() => safeBack(router, '/settings')} />

      <Card style={styles.card}>
        <Text variant="cardTitle">Verileriniz</Text>
        <Text variant="body" tone="secondary">
          Hesap, ilerleme, sınav sonucu ve kaydedilen kurs bilgileri hosted Supabase
          üzerinde saklanır. Aynı hesapla oturum açtığınız her cihazda bu verilere erişirsiniz.
        </Text>
        <Text variant="body" tone="secondary">
          Parolalar düz metin olarak saklanmaz; Supabase Auth tarafından güvenli biçimde saklanır (hashlenmiş).
          Sınav cevap anahtarları değerlendirme tamamlanana kadar istemciye gönderilmez.
        </Text>
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Kurumsal metinler</Text>
        <Text variant="body" tone="secondary">
          Kullanım koşulları ve kurumsal gizlilik politikası üniversite tarafından
          yayımlandığında bu ekranda gösterilecektir. Onaysız hukuki metin üretilmez.
        </Text>
        <Button
          label="Onaylarımı Görüntüle"
          variant="secondary"
          size="md"
          fullWidth
          onPress={() => router.push('/settings/consents' as never)}
        />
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
