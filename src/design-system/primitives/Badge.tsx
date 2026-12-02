import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Icon, type IconName } from './Icon';
import { Text, type TextColorTone } from './Text';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  icon?: IconName;
  tabular?: boolean;
  testID?: string;
}

export function Badge({ label, tone = 'neutral', icon, tabular, testID }: BadgeProps) {
  const { colors } = useTheme();
  const useTabular = tabular ?? /\d/.test(label);

  const bgMap: Record<BadgeTone, string> = {
    neutral: colors.surfaceMuted,
    accent: colors.accent.subtle,
    success: colors.successSubtle,
    warning: colors.warningSubtle,
    danger: colors.dangerSubtle,
    info: colors.infoSubtle,
  };

  const textToneMap: Record<BadgeTone, TextColorTone> = {
    neutral: 'secondary',
    accent: 'accent',
    success: 'success',
    warning: 'warning',
    danger: 'danger',
    info: 'info',
  };

  return (
    <View
      testID={testID}
      style={[
        styles.base,
        {
          backgroundColor: bgMap[tone],
          borderRadius: RADIUS.pill,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={13} tone={textToneMap[tone]} /> : null}
      <Text variant="caption" tone={textToneMap[tone]} tabular={useTabular}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
});
