import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SPACING } from '@/design-system/tokens';
import { Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { safeBack } from '@/design-system/navigation/safeBack';
import { listPublishedLegalDocuments, type LegalDocument } from '../data/legalRepository';
import { getLanguage, localeTag } from '@/localization/languageStore';

export function LegalDocumentScreen() {
  const router = useRouter();
  const goBack = () => safeBack(router, '/');
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [doc, setDoc] = useState<LegalDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noPublishedDocuments, setNoPublishedDocuments] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);
  const effectiveDate = doc?.effectiveAt ? new Date(doc.effectiveAt) : null;
  const effectiveLabel = effectiveDate && !Number.isNaN(effectiveDate.getTime())
    ? effectiveDate.toLocaleDateString(localeTag(getLanguage()))
    : null;
  const showSkeleton = useDelayedLoading(loading);
  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadToken((token) => token + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void listPublishedLegalDocuments()
      .then((docs) => {
        if (!active) return;
        setNoPublishedDocuments(docs.length === 0);
        const found = docs.find((item) => item.id === id) ?? null;
        setDoc(found);
      })
      .catch(() => { if (active) setError('Belge yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, reloadToken]);

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container}>
      <Header title={doc?.title ?? 'Yasal Belge'} showBack onBack={goBack} />
      {showSkeleton ? <Card style={styles.card}><Skeleton height={180} testID="legal-loading-skeleton" /></Card> : error ? (
        <View style={styles.centered}><ErrorState message={error} onRetry={reload} /></View>
      ) : noPublishedDocuments ? (
        <View style={styles.centered}>
          <EmptyState
            title="Henüz yayımlanmış belge yok"
            description="Kurumsal metinler üniversite tarafından onaylanıp yayımlandığında burada görünecek. Onaysız metin gösterilmez."
            icon="document-text-outline"
            actionLabel="Geri Dön"
            onAction={goBack}
            testID="legal-no-documents"
          />
        </View>
      ) : !doc ? (
        <View style={styles.centered}>
          <EmptyState
            title="Belge bulunamadı"
            description="Bağlantı eski olabilir veya belge yayından kaldırılmış olabilir."
            icon="search-outline"
            actionLabel="Geri Dön"
            onAction={goBack}
            testID="legal-document-not-found"
          />
        </View>
      ) : (
        <Card style={styles.card}>
          <View style={styles.metadata}>
            <Text variant="bodySmall" tone="secondary">Sürüm v{doc.version}</Text>
            {effectiveLabel ? <Text variant="bodySmall" tone="secondary">Yürürlük: {effectiveLabel}</Text> : null}
          </View>
          <Text variant="body">{doc.content}</Text>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  centered: { flexGrow: 1, justifyContent: 'center' },
});
