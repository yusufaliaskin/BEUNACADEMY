import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import type { UserId } from '@/contracts/models';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import { Badge, Button, Card, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { useLegalConsent } from '../hooks/useLegal';

export function ConsentsScreen({ accountId }: { accountId?: UserId | null }) {
  const router = useRouter();
  const { session } = useAuthGate();
  const userId = accountId !== undefined ? accountId : (session?.user.id ?? null);
  const legal = useLegalConsent(userId);
  const acceptanceMap = useMemo(
    () => new Map(legal.acceptances.map((item) => [item.documentId, item.acceptedAt])),
    [legal.acceptances],
  );

  return (
    <Screen scroll contentStyle={styles.container} testID="consents-screen">
      <Header title="Onaylarım" showBack onBack={() => router.back()} />
      {legal.loading ? (
        <Card style={styles.card}><Skeleton height={64} /><Skeleton height={64} /></Card>
      ) : legal.error ? (
        <ErrorState message={legal.error} onRetry={() => void legal.reload()} />
      ) : legal.documents.length === 0 ? (
        <Card style={styles.card}>
          <Text variant="body" tone="secondary">
            Henüz yayımlanmış yasal belge bulunmuyor. Belgeler üniversite onayıyla yayımlandığında burada listelenir.
          </Text>
        </Card>
      ) : (
        <>
          {legal.documents.map((doc) => {
            const acceptedAt = acceptanceMap.get(doc.id);
            return (
              <Card key={doc.id} style={styles.card}>
                <Text variant="cardTitle">{doc.title}</Text>
                <Text variant="caption" tone="secondary">Sürüm v{doc.version} · {doc.locale.toUpperCase()}</Text>
                <Badge
                  label={acceptedAt ? `Kabul edildi: ${acceptedAt.slice(0, 10)}` : 'Kabul gerekli'}
                  tone={acceptedAt ? 'success' : 'warning'}
                />
                <Button
                  label="Belgeyi Görüntüle"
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
              label="Güncel Belgeleri Kabul Et"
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
  card: { gap: SPACING.sm },
});
