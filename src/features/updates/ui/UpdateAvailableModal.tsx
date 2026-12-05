import React from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Button, Card, Icon, Text } from '@/design-system/primitives';
import { useAppUpdate } from '../providers/UpdateProvider';

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateAvailableModal() {  const { colors } = useTheme();
  const {
    modalVisible,
    phase,
    candidate,
    error,
    progress,
    currentVersionName,
    closeModal,
    dismissUpdate,
    downloadUpdate,
    cancelDownload,
    installUpdate,
  } = useAppUpdate();

  if (!modalVisible || !candidate) return null;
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

  return (
    <Modal visible transparent animationType="fade" onRequestClose={busy ? () => undefined : closeModal}>
      <View style={styles.backdrop}>
        <Card style={styles.card} testID="update-modal">
          <View style={styles.headerRow}>
            <View style={[styles.iconBadge, { backgroundColor: colors.accent.subtle }]}>
              <Icon name="cloud-download-outline" size={24} color={colors.accent.primary} />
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
              <Text variant="caption" tone="secondary">
                {phase === 'VERIFYING'
                  ? 'Dosya doğrulanıyor…'
                  : `${formatMegabytes(progress.received)} / ${formatMegabytes(progress.total)} (%${progress.percent})`}
              </Text>
            </View>
          ) : null}

          {error ? <Text variant="caption" tone="danger">{error}</Text> : null}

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
                <Button label="Daha Sonra" variant="ghost" size="md" fullWidth onPress={dismissUpdate} />
              </>
            )}
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 10, 22, 0.62)',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  card: {
    gap: SPACING.md,
    borderRadius: RADIUS.card,
    maxHeight: '82%',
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
