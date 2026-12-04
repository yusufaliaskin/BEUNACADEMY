import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SPACING } from '@/design-system/tokens';
import { Card, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { listPublishedLegalDocuments, type LegalDocument } from '../data/legalRepository';

export function LegalDocumentScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [doc, setDoc] = useState<LegalDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void listPublishedLegalDocuments()
      .then((docs) => {
        if (!active) return;
        const found = docs.find((item) => item.id === id) ?? null;
        if (!found) setError('Belge bulunamadı.');
        setDoc(found);
      })
      .catch(() => setError('Belge yüklenemedi.'))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  return (
    <Screen scroll contentStyle={styles.container}>
      <Header title={doc?.title ?? 'Yasal Belge'} showBack onBack={() => router.back()} />
      {loading ? <Card style={styles.card}><Skeleton height={180} /></Card> : error ? (
        <ErrorState message={error} onRetry={() => router.replace('/settings/legal')} />
      ) : doc ? (
        <Card style={styles.card}>
          <Text variant="caption" tone="secondary">Sürüm v{doc.version}</Text>
          <Text variant="body">{doc.content}</Text>
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ container: { gap: SPACING.lg }, card: { gap: SPACING.md } });
