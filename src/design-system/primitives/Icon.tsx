import React from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/providers/ThemeProvider';
import type { TextColorTone } from './Text';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export interface IconProps {
  name: IconName;
  size?: number;
  tone?: TextColorTone;
  color?: string;
  accessibilityLabel?: string;
  testID?: string;
}

export function Icon({
  name,
  size = 20,
  tone = 'primary',
  color,
  accessibilityLabel,
  testID,
}: IconProps) {
  const { colors } = useTheme();

  const colorMap: Record<TextColorTone, string> = {
    primary: colors.text.primary,
    secondary: colors.text.secondary,
    muted: colors.text.muted,
    inverse: colors.text.inverse,
    accent: colors.accent.primary,
    brand: colors.brand.primary,
    onPrimary: colors.accent.onPrimary,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
    info: colors.info,
  };

  return (
    <Ionicons
      testID={testID}
      name={name}
      size={size}
      color={color ?? colorMap[tone]}
      accessibilityLabel={accessibilityLabel}
      aria-hidden={Platform.OS === 'web' && !accessibilityLabel ? true : undefined}
      accessible={Boolean(accessibilityLabel)}
    />
  );
}
