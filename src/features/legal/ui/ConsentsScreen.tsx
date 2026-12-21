import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { UserId } from '@/contracts/models';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import { Badge, Button, Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { useLegalConsent } from '../hooks/useLegal';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

export function ConsentsScreen({ accountId }: { accountId?: UserId | null }) {
  const router = useRouter();
  const { session } = useAuthGate();
  const userId = accountId !== undefined ? accountId : (session?.user.id ?? null);
  const legal = useLegalConsent(userId);
  const showSkeleton = useDelayedLoading(legal.loading);
  const acceptanceMap = useMemo(
    () => new Map(legal.acceptances.map((item) => [item.documentId, item.acceptedAt])),
    [legal.acceptances],
  );

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="consents-screen">
      <Header title="Onaylarım" showBack onBack={() => safeBack(router, '/settings')} />
      {showSkeleton ? (
        <Card style={styles.card}><Skeleton height={64} /><Skeleton height={64} /></Card>
      ) : legal.error ? (
        <ErrorState message={legal.error} onRetry={() => void legal.reload()} />
      ) : legal.documents.length === 0 ? (
        <EmptyState
          title="Yayımlanmış belge yok"
          description="Henüz yayımlanmış yasal belge bulunmuyor. Belgeler üniversite onayıyla yayımlandığında burada listelenir."
          icon="document-text-outline"
        />
      ) : (
        <>
          {legal.documents.map((doc) => {
            const acceptedAt = acceptanceMap.get(doc.id);
            return (
              <Card key={doc.id} style={styles.card} testID={`consents-card-${doc.id}`}>
                <View style={styles.headerRow} testID={`consents-card-header-${doc.id}`}>
                  <View style={styles.titleBlock}>
                    <Text variant="cardTitle" testID={`consents-doc-title-${doc.id}`}>{doc.title}</Text>
                    <Text variant="bodySmall" tone="secondary">Sürüm v{doc.version} · {doc.locale.toUpperCase()}</Text>
                  </View>
                  <Badge
                    label={doc.documentType !== 'terms' ? 'Bilgilendirme' : acceptedAt ? `Kabul edildi: ${acceptedAt.slice(0, 10)}` : 'Kabul gerekli'}
                    tone={doc.documentType !== 'terms' ? 'neutral' : acceptedAt ? 'success' : 'warning'}
                  />
                </View>
                <Button
                  label="Belgeyi Görüntüle"
                  accessibilityLabel={`${doc.title} (v${doc.version}) belgesini görüntüle`}
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={() => router.push({ pathname: '/settings/legal-document/[id]', params: { id: doc.id } })}
                />
              </Card>
            );
          })}
          {legal.missing.length > 0 ? (
            <Button
              label="Kullanım Koşullarını Kabul Et"
              variant="primary"
              size="lg"
              fullWidth
              loading={legal.accepting}
              onPress={() => void legal.acceptMissing()}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: SPACING.sm,
    rowGap: SPACING.xs,
  },
  // The title block keeps a 150dp basis so the status badge wraps onto its own line
  // on narrow screens; minWidth stays 0 so the row can never overflow the card.
  titleBlock: { flexGrow: 1, flexShrink: 1, flexBasis: 150, minWidth: 0, gap: SPACING.xs },
});
