import React from 'react';
import { Text as RNText, type TextProps as RNTextProps, type StyleProp, type TextStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { useReadingScale } from './ReadingScale';
import {
  MAX_FONT_SIZE_MULTIPLIER,
  TABULAR_NUMS_STYLE,
  TYPOGRAPHY_SCALE,
  type TypographyVariant,
} from '@/design-system/tokens';

export type TextColorTone =
  | 'primary'
  | 'secondary'
  | 'muted'
  | 'inverse'
  | 'accent'
  | 'onPrimary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info';

export interface TextProps extends Omit<RNTextProps, 'style'> {
  variant?: TypographyVariant;
  tone?: TextColorTone;
  tabular?: boolean;
  align?: TextStyle['textAlign'];
  style?: StyleProp<TextStyle>;
}

export function Text({
  variant = 'body',
  tone = 'primary',
  tabular = false,
  align,
  maxFontSizeMultiplier = MAX_FONT_SIZE_MULTIPLIER,
  style,
  children,
  ...rest
}: TextProps) {
  const { colors, fontScale } = useTheme();
  const readingScale = useReadingScale();
  const token = TYPOGRAPHY_SCALE[variant];

  const colorMap: Record<TextColorTone, string> = {
    primary: colors.text.primary,
    secondary: colors.text.secondary,
    muted: colors.text.muted,
    inverse: colors.text.inverse,
    accent: colors.accent.primary,
    onPrimary: colors.accent.onPrimary,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
    info: colors.info,
  };

  return (
    <RNText
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={[
        {
          fontSize: token.fontSize * readingScale * fontScale,
          lineHeight: token.lineHeight * readingScale * fontScale,
          fontWeight: token.fontWeight,
          letterSpacing: token.letterSpacing,
          color: colorMap[tone],
          textAlign: align,
        },
        tabular ? TABULAR_NUMS_STYLE : undefined,
        style,
      ]}
      {...rest}
    >
      {children}
    </RNText>
  );
}
