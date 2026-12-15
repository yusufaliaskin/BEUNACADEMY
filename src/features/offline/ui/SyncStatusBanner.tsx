import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { OutboxState } from '@/lib/offline/types';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Button, Icon, Text } from '@/design-system/primitives';

export type SyncDisplayState = OutboxState | 'local_saved';

export interface SyncStatusBannerProps {
  readonly state: SyncDisplayState;
  readonly detail?: string | null;
  readonly onRetry?: () => void;
  readonly onResolveConflict?: () => void;
  readonly testID?: string;
}

interface SyncPresentation {
  readonly label: string;
  readonly isAlert: boolean;
  readonly tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
  readonly icon: 'save-outline' | 'time-outline' | 'sync-outline' | 'checkmark-circle-outline' | 'warning-outline' | 'alert-circle-outline' | 'help-circle-outline';
}

const SYNC_PRESENTATION: Readonly<Record<SyncDisplayState, SyncPresentation>> = {
  local_saved: {
    label: 'Cihazda yerel olarak kaydedildi',
    isAlert: false,
    tone: 'neutral',
    icon: 'save-outline',
  },
  queued: {
    label: 'Eşitleme kuyruğunda bekliyor',
    isAlert: false,
    tone: 'neutral',
    icon: 'time-outline',
  },
  syncing: {
    label: 'Sunucu ile eşitleniyor…',
    isAlert: false,
    tone: 'accent',
    icon: 'sync-outline',
  },
  confirmed: {
    label: 'Sunucuya kaydedildi',
    isAlert: false,
    tone: 'success',
    icon: 'checkmark-circle-outline',
  },
  conflict: {
    label: 'Sürüm çakışması oluştu; sunucu sürümü ile karşılaştırın',
    isAlert: true,
    tone: 'warning',
    icon: 'warning-outline',
  },
  failed: {
    label: 'Eşitleme başarısız oldu; değişiklikler cihazda bekliyor',
    isAlert: true,
    tone: 'danger',
    icon: 'alert-circle-outline',
  },
  unknown_outcome: {
    label: 'Sunucu yanıtı doğrulanamadı; güvenli tekrar denenebilir',
    isAlert: true,
    tone: 'warning',
    icon: 'help-circle-outline',
  },
};

export function SyncStatusBanner({
  state,
  detail,
  onRetry,
  onResolveConflict,
  testID,
}: SyncStatusBannerProps) {
  const { colors } = useTheme();
  const meta = SYNC_PRESENTATION[state];

  const palette =
    meta.tone === 'success'
      ? { bg: colors.successSubtle, border: colors.success, textTone: 'success' as const }
      : meta.tone === 'warning'
        ? { bg: colors.warningSubtle, border: colors.warning, textTone: 'warning' as const }
        : meta.tone === 'danger'
          ? { bg: colors.dangerSubtle, border: colors.danger, textTone: 'danger' as const }
          : meta.tone === 'accent'
            ? { bg: colors.brand.soft, border: colors.brand.primary, textTone: 'accent' as const }
            : { bg: colors.surfaceMuted, border: colors.border.subtle, textTone: 'secondary' as const };

  return (
    <View
      testID={testID}
      accessibilityRole={meta.isAlert ? 'alert' : 'summary'}
      style={[
        styles.banner,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderRadius: RADIUS.md,
        },
      ]}
    >
      <View style={styles.row}>
        <Icon name={meta.icon} size={18} tone={meta.tone === 'neutral' ? 'secondary' : meta.tone} />
        <View style={styles.copy}>
          <Text variant="caption" tone={palette.textTone}>
            {meta.label}
          </Text>
          {detail ? (
            <Text variant="caption" tone="secondary">
              {detail}
            </Text>
          ) : null}
        </View>
      </View>
      {(state === 'failed' || state === 'unknown_outcome') && onRetry ? (
        <Button
          label="Tekrar Dene"
          variant="secondary"
          size="sm"
          onPress={onRetry}
          testID={testID ? `${testID}-retry` : undefined}
        />
      ) : null}
      {state === 'conflict' && onResolveConflict ? (
        <Button
          label="Çakışmayı Çöz"
          variant="secondary"
          size="sm"
          onPress={onResolveConflict}
          testID={testID ? `${testID}-resolve` : undefined}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
    minHeight: 44,
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
