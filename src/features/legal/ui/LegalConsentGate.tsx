import React, { useContext } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import { BORDER_WIDTH, RADIUS, SPACING, getElevationStyle } from '@/design-system/tokens';
import { Button, Divider, Icon, Text } from '@/design-system/primitives';
import { useLegalConsent } from '../hooks/useLegal';

/** Blocks the app only while published legal documents await explicit acceptance. */
export function LegalConsentGate() {
  const { session } = useAuthGate();
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { dialogMaxWidth, height, isShortLandscape } = useWindowSizeClass();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const { documents, missing, loading, error, accepting, acceptMissing } = useLegalConsent(session?.user.id ?? null);

  if (!session || loading || documents.length === 0 || missing.length === 0) return null;

  const maxDialogHeight = Math.max(
    280,
    height - Math.max(insets.top + insets.bottom, SPACING.xxxl * 2),
  );

  return (
    <Modal visible transparent animationType={reduceMotion ? 'none' : 'fade'}>
      <View
        style={[
          styles.backdrop,
          {
            backgroundColor: colors.scrim,
            paddingTop: Math.max(insets.top, isShortLandscape ? SPACING.md : SPACING.xl),
            paddingBottom: Math.max(insets.bottom, isShortLandscape ? SPACING.md : SPACING.xl),
            paddingHorizontal: isShortLandscape ? SPACING.md : SPACING.xl,
          },
        ]}
      >
        <View
          accessibilityViewIsModal
          testID="legal-consent-gate"
          style={[
            styles.dialog,
            getElevationStyle('elevated', resolvedMode),
            {
              maxWidth: dialogMaxWidth,
              maxHeight: maxDialogHeight,
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.border.subtle,
              borderRadius: RADIUS.dialog,
            },
          ]}
        >
          <View style={styles.headerRow}>
            <View style={[styles.iconBadge, { backgroundColor: colors.brand.soft }]}>
              <Icon name="document-text-outline" size={20} color={colors.brand.primary} />
            </View>
            <Text variant="sectionTitle" style={styles.flex1}>Kullanım Koşulları</Text>
          </View>
          <Text variant="body" tone="secondary">
            Devam etmek için güncel belgeleri okuyup kabul etmeniz gerekiyor.
          </Text>
          {error ? <Text variant="caption" tone="danger" accessibilityRole="alert">{error}</Text> : null}
          <ScrollView style={styles.docList} contentContainerStyle={styles.docListContent}>
            {missing.map((doc, idx) => (
              <View key={doc.id} style={styles.docBlock}>
                {idx > 0 ? <Divider /> : null}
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
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialog: {
    width: '100%',
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: { flex: 1 },
  docList: { maxHeight: 300 },
  docListContent: { gap: SPACING.md },
  docBlock: { gap: SPACING.xs },
});
