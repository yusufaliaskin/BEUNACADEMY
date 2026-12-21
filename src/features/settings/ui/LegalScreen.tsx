import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { safeBack } from '@/design-system/navigation/safeBack';
import { Button, Card, Header, ListRow, Screen, Skeleton, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { listPublishedLegalDocuments } from '@/features/legal/data/legalRepository';

/**
 * Legal/privacy state page. It states only verified data-handling facts, lists the
 * published institutional legal documents from the legal repository and links to
 * the user's consents.
 */
export function LegalScreen() {
  const router = useRouter();
  const legalDocsQuery = useQuery({
    queryKey: ['legal', 'published'],
    queryFn: () => listPublishedLegalDocuments(),
    staleTime: 60_000,
  });
  const documents = legalDocsQuery.data ?? [];
  const showSkeleton = useDelayedLoading(legalDocsQuery.isLoading);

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
          Üniversite tarafından yayımlanan kullanım koşulları, gizlilik politikası ve KVKK
          aydınlatma metni burada listelenir. Onaysız hukuki metin üretilmez.
        </Text>
        {showSkeleton ? (
          <View style={styles.documentList}>
            <Skeleton height={56} testID="legal-screen-loading" />
            <Skeleton height={56} />
          </View>
        ) : legalDocsQuery.isError ? (
          <View style={styles.notice}>
            <Text variant="caption" tone="danger" accessibilityRole="alert">
              Yasal belgeler yüklenemedi.
            </Text>
            <Button
              label="Tekrar Dene"
              variant="secondary"
              size="sm"
              onPress={() => void legalDocsQuery.refetch()}
              testID="legal-screen-retry"
            />
          </View>
        ) : documents.length === 0 ? (
          <Text variant="body" tone="secondary">
            Yayımlanmış kurumsal metin bulunmuyor. Belgeler üniversite onayıyla yayımlandığında burada listelenir.
          </Text>
        ) : (
          <View style={styles.documentList}>
            {documents.map((doc) => (
              <ListRow
                key={doc.id}
                title={doc.title}
                subtitle={`Sürüm v${doc.version} · ${doc.locale.toUpperCase()}`}
                accessibilityLabel={`${doc.title} (v${doc.version}) belgesini görüntüle`}
                onPress={() =>
                  router.push({ pathname: '/settings/legal-document/[id]', params: { id: doc.id } })
                }
                testID={`legal-screen-document-${doc.id}`}
              />
            ))}
          </View>
        )}
      </Card>

      <Button
        label="Onaylarımı Görüntüle"
        variant="secondary"
        size="md"
        fullWidth
        onPress={() => router.push('/settings/consents' as never)}
        testID="legal-screen-consents"
      />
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
  notice: {
    gap: SPACING.xs,
    alignItems: 'flex-start',
  },
  documentList: {
    gap: SPACING.xs,
  },
});
