import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Button, Icon, Text } from '@/design-system/primitives';

export type DraftBannerState = 'recovered' | 'write_failed' | 'quarantined';

export interface DraftPersistenceBannerProps {
  readonly state: DraftBannerState;
  readonly updatedAtLabel?: string | null;
  readonly detail?: string | null;
  readonly onRestore?: () => void;
  readonly onDismiss?: () => void;
  readonly onRetrySave?: () => void;
  readonly testID?: string;
}

export function DraftPersistenceBanner({
  state,
  updatedAtLabel,
  detail,
  onRestore,
  onDismiss,
  onRetrySave,
  testID,
}: DraftPersistenceBannerProps) {
  const { colors } = useTheme();
  const isAlert = state === 'write_failed' || state === 'quarantined';

  const palette =
    state === 'write_failed'
      ? { bg: colors.dangerSubtle, border: colors.danger, textTone: 'danger' as const }
      : state === 'quarantined'
        ? { bg: colors.warningSubtle, border: colors.warning, textTone: 'warning' as const }
        : { bg: colors.brand.soft, border: colors.brand.primary, textTone: 'accent' as const };

  const title =
    state === 'recovered'
      ? updatedAtLabel
        ? `Cihazda kaydedilmiş bir taslak bulundu (${updatedAtLabel}).`
        : 'Cihazda kaydedilmiş bir taslak bulundu.'
      : state === 'write_failed'
        ? 'Taslak cihazda kaydedilemedi; değişiklikleriniz yalnızca geçici bellekte.'
        : 'Önceki taslak uyumsuz veya bozuk veri nedeniyle güvenli biçimde karantinaya alındı.';

  return (
    <View
      testID={testID}
      accessibilityRole={isAlert ? 'alert' : 'summary'}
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
        <Icon
          name={state === 'recovered' ? 'document-text-outline' : 'alert-circle-outline'}
          size={18}
          tone={state === 'write_failed' ? 'danger' : state === 'quarantined' ? 'warning' : 'accent'}
        />
        <View style={styles.copy}>
          <Text variant="caption" tone={palette.textTone}>
            {title}
          </Text>
          {detail ? (
            <Text variant="caption" tone="secondary">
              {detail}
            </Text>
          ) : null}
        </View>
      </View>

      {state === 'recovered' ? (
        <View style={styles.actions}>
          {onRestore ? (
            <Button label="Taslağı Geri Yükle" variant="primary" size="sm" onPress={onRestore} />
          ) : null}
          {onDismiss ? (
            <Button label="Vazgeç" variant="ghost" size="sm" onPress={onDismiss} />
          ) : null}
        </View>
      ) : null}

      {state === 'write_failed' && onRetrySave ? (
        <View style={styles.actions}>
          <Button label="Tekrar Kaydet" variant="secondary" size="sm" onPress={onRetrySave} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
    minHeight: 44,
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
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
});
