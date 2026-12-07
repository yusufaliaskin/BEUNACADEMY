import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS } from '@/design-system/tokens';
import { Icon, type IconName } from '@/design-system/primitives';

export type SettingsIconTone = 'brand' | 'accent' | 'neutral' | 'danger' | 'success';

export interface SettingsIconBadgeProps {
  readonly name: IconName;
  readonly tone?: SettingsIconTone;
}

export function SettingsIconBadge({ name, tone = 'brand' }: SettingsIconBadgeProps) {
  const { colors } = useTheme();

  const backgroundColor =
    tone === 'danger'
      ? colors.dangerSubtle
      : tone === 'success'
        ? colors.successSubtle
        : tone === 'accent'
          ? colors.brand.redSoft
          : tone === 'neutral'
            ? colors.surfaceMuted
            : colors.brand.soft;

  const iconColor =
    tone === 'danger'
      ? colors.danger
      : tone === 'success'
        ? colors.success
        : tone === 'accent'
          ? colors.brand.red
          : tone === 'neutral'
            ? colors.text.secondary
            : colors.brand.primary;

  return (
    <View style={[styles.badge, { backgroundColor }]}>
      <Icon name={name} size={18} color={iconColor} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
