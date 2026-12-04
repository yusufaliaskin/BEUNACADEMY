import React from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import { Button, Card, Text } from '@/design-system/primitives';
import { useLegalConsent } from '../hooks/useLegal';

/** Blocks the app only while published legal documents await explicit acceptance. */
export function LegalConsentGate() {
  const { session } = useAuthGate();
  const { documents, missing, loading, error, accepting, acceptMissing } = useLegalConsent(session?.user.id ?? null);

  if (!session || loading || documents.length === 0 || missing.length === 0) return null;

  return (
    <Modal visible transparent animationType="fade">
      <View style={styles.backdrop}>
        <Card style={styles.card} testID="legal-consent-gate">
          <Text variant="sectionTitle">Kullanım Koşulları</Text>
          <Text variant="body" tone="secondary">
            Devam etmek için güncel belgeleri okuyup kabul etmeniz gerekiyor.
          </Text>
          {error ? <Text variant="caption" tone="danger">{error}</Text> : null}
          <ScrollView style={styles.docList} contentContainerStyle={styles.docListContent}>
            {missing.map((doc) => (
              <View key={doc.id} style={styles.docBlock}>
                <Text variant="label">{doc.title} (v{doc.version})</Text>
                <Text variant="caption" tone="secondary" numberOfLines={8}>{doc.content}</Text>
              </View>
            ))}
          </ScrollView>
          <Text variant="caption" tone="muted">
            Kabul tarihi sunucu tarafından kaydedilir ve Onaylarım ekranından görülebilir.
          </Text>
          <Button
            label="Okudum ve Kabul Ediyorum"
            variant="primary"
            size="lg"
            fullWidth
            loading={accepting}
            disabled={accepting}
            onPress={() => void acceptMissing()}
          />
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(4,10,22,0.7)', justifyContent: 'center', padding: SPACING.xl },
  card: { gap: SPACING.md, maxHeight: '86%' },
  docList: { maxHeight: 300 },
  docListContent: { gap: SPACING.md },
  docBlock: { gap: SPACING.xs },
});
