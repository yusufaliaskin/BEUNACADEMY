import React, { useContext } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import { BORDER_WIDTH, MOTION_DURATION, RADIUS, SPACING, getElevationStyle } from '@/design-system/tokens';
import { Button, Icon, Text } from '@/design-system/primitives';
import { useModalReturnFocus } from '@/design-system/primitives/useModalReturnFocus';
import { useAppUpdate } from '../providers/UpdateProvider';

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Presents available app updates, download progress, and install prompts.
 * Retains Modal for dynamic non-dismissible busy states (DOWNLOADING/VERIFYING/INSTALLING)
 * while matching Dialog tokens, safe-area insets, and Reanimated entrance motion.
 */
export function UpdateAvailableModal() {
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { dialogMaxWidth, height, isShortLandscape } = useWindowSizeClass();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const {
    modalVisible,
    phase,
    candidate,
    error,
    progress,
    currentVersionName,
    closeModal,
    dismissUpdate,
    isMandatory,
    downloadUpdate,
    cancelDownload,
    installUpdate,
  } = useAppUpdate();

  const visible = modalVisible && Boolean(candidate);
  const restoreFocus = useModalReturnFocus(visible);
  if (!visible || !candidate) return null;
  const previewFixture = __DEV__ && process.env.EXPO_PUBLIC_UPDATE_PREVIEW === '1';
  const manifest = candidate.manifest;
  const busy = phase === 'DOWNLOADING' || phase === 'VERIFYING' || phase === 'INSTALLING';
  const title = phase === 'DOWNLOADING'
    ? 'Güncelleme indiriliyor'
    : phase === 'VERIFYING'
      ? 'Güncelleme doğrulanıyor'
      : phase === 'READY_TO_INSTALL' || phase === 'INSTALL_PERMISSION_REQUIRED'
        ? 'Güncelleme kuruluma hazır'
        : phase === 'ERROR'
          ? 'Güncelleme doğrulanamadı'
          : 'Güncelleme Mevcut';

  const maxDialogHeight = Math.max(
    280,
    height - Math.max(insets.top + insets.bottom, SPACING.xxxl * 2),
  );

  return (
    <Modal
      visible
      transparent
      animationType="none"
      accessibilityLabel={title}
      onRequestClose={busy ? () => undefined : closeModal}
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
            ? { role: 'dialog' as const, 'aria-modal': true, accessibilityLabel: title }
            : {})}
          testID="update-modal"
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
              <Icon name="cloud-download-outline" size={22} color={colors.brand.primary} />
            </View>
            <View style={styles.headerText}>
              <Text variant="sectionTitle">{title}</Text>
              <Text variant="caption" tone="secondary">
                {currentVersionName} → {manifest.versionName}
              </Text>
            </View>
          </View>

          {previewFixture ? (
            <View style={[styles.fixtureBadge, { backgroundColor: colors.accent.subtle }]} testID="update-fixture-label">
              <Text variant="caption" tone="accent">TEST — Güncelleme simülasyonu (APK kurulmaz)</Text>
            </View>
          ) : null}

          <Text variant="body" tone="secondary">
            Yeni sürüm {formatMegabytes(manifest.sizeBytes)} boyutunda. Kurulum Android onayıyla yapılır.
          </Text>

          {manifest.releaseNotes.length > 0 ? (
            <ScrollView style={styles.notes} contentContainerStyle={styles.notesContent}>
              {manifest.releaseNotes.map((note, index) => (
                <Text key={`${index}-${note.slice(0, 12)}`} variant="body" tone="secondary">
                  • {note}
                </Text>
              ))}
            </ScrollView>
          ) : null}

          {progress && (phase === 'DOWNLOADING' || phase === 'VERIFYING') ? (
            <View style={styles.progressBlock}>
              <View style={[styles.progressTrack, { backgroundColor: colors.surfaceMuted }]}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${phase === 'VERIFYING' ? 100 : progress.percent}%`, backgroundColor: colors.accent.primary },
                  ]}
                />
              </View>
              <Text variant="caption" tone="secondary" tabular>
                {phase === 'VERIFYING'
                  ? 'Dosya doğrulanıyor…'
                  : `${formatMegabytes(progress.received)} / ${formatMegabytes(progress.total)} (%${progress.percent})`}
              </Text>
            </View>
          ) : null}

          {error ? <Text variant="caption" tone="danger" accessibilityRole="alert">{error}</Text> : null}

          <View style={styles.actions}>
            {phase === 'DOWNLOADING' || phase === 'VERIFYING' ? (
              <Button label="İptal Et" variant="secondary" size="lg" fullWidth onPress={() => void cancelDownload()} />
            ) : phase === 'READY_TO_INSTALL' || phase === 'INSTALL_PERMISSION_REQUIRED' ? (
              <>
                <Button
                  label="Kur"
                  variant="primary"
                  size="lg"
                  fullWidth
                  onPress={() => void installUpdate()}
                />
                <Button label="Kapat" variant="ghost" size="md" fullWidth onPress={closeModal} />
              </>
            ) : phase === 'ERROR' || phase === 'CANCELLED' ? (
              <>
                <Button label="Tekrar Dene" variant="primary" size="lg" fullWidth onPress={() => void downloadUpdate()} />
                <Button label="Kapat" variant="ghost" size="md" fullWidth onPress={dismissUpdate} />
              </>
            ) : (
              <>
                <Button
                  label="Şimdi Güncelle"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={phase === 'INSTALLING'}
                  onPress={() => void downloadUpdate()}
                />
                {!isMandatory && (
                  <Button label="Daha Sonra" variant="ghost" size="md" fullWidth onPress={dismissUpdate} />
                )}
              </>
            )}
          </View>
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
    gap: SPACING.md,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  fixtureBadge: {
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  notes: {
    maxHeight: 180,
  },
  notesContent: {
    gap: SPACING.xs,
  },
  progressBlock: {
    gap: SPACING.xs,
  },
  progressTrack: {
    height: 6,
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: RADIUS.pill,
  },
  actions: {
    gap: SPACING.sm,
  },
});
