import React, { useContext } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import { BORDER_WIDTH, MOTION_DURATION, RADIUS, SPACING, getElevationStyle } from '@/design-system/tokens';
import { Button, Divider, Icon, Skeleton, Text } from '@/design-system/primitives';
import { useModalReturnFocus } from '@/design-system/primitives/useModalReturnFocus';
import { useLegalConsent } from '../hooks/useLegal';

/**
 * Blocks the app only while published legal documents await explicit acceptance.
 * Uses a non-dismissible Modal (Dialog/BottomSheet always expose cancel/backdrop
 * dismiss) styled with Dialog tokens, safe-area insets and Reanimated entrance.
 */
export function LegalConsentGate() {
  const { session } = useAuthGate();
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { dialogMaxWidth, height, isShortLandscape } = useWindowSizeClass();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const { missing, loading, error, accepting, acceptMissing, reload } = useLegalConsent(session?.user.id ?? null);
  const visible = Boolean(session) && (loading || Boolean(error) || missing.length > 0);
  const restoreFocus = useModalReturnFocus(visible);

  if (!visible) return null;

  const maxDialogHeight = Math.max(
    280,
    height - Math.max(insets.top + insets.bottom, SPACING.xxxl * 2),
  );

  return (
    <Modal
      visible
      transparent
      animationType="none"
      accessibilityLabel="Kullanım Koşulları"
      onRequestClose={() => undefined}
      onDismiss={restoreFocus}
    >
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
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(MOTION_DURATION.standard.default)}
          accessibilityViewIsModal
          {...(Platform.OS === 'web'
            ? { role: 'dialog' as const, 'aria-modal': true, accessibilityLabel: 'Kullanım Koşulları' }
            : {})}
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
          {loading ? (
            <View accessibilityLabel="Yasal belgeler yükleniyor" style={styles.skeletonStack}>
              <Skeleton height={18} width="65%" />
              <Skeleton height={14} width="100%" />
              <Skeleton height={14} width="85%" />
            </View>
          ) : error && missing.length === 0 ? (
            <>
              <Text variant="body" tone="danger" accessibilityRole="alert">{error}</Text>
              <Button label="Tekrar Dene" variant="secondary" fullWidth onPress={reload} />
            </>
          ) : <>
          <Text variant="body" tone="secondary">
            Devam etmek için güncel kullanım koşullarını okuyup kabul edin.
          </Text>
          {error ? <Text variant="caption" tone="danger" accessibilityRole="alert">{error}</Text> : null}
          <ScrollView style={styles.docList} contentContainerStyle={styles.docListContent}>
            {missing.map((doc, idx) => (
              <View key={doc.id} style={styles.docBlock}>
                {idx > 0 ? <Divider /> : null}
                <Text variant="label">{doc.title} (v{doc.version})</Text>
                <Text variant="bodySmall" tone="secondary">{doc.content}</Text>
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
          </>}
        </Animated.View>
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
  skeletonStack: { gap: SPACING.sm },
  docBlock: { gap: SPACING.xs },
});
