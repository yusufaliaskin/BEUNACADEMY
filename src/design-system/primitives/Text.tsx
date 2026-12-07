import React from 'react';
import { Text as RNText, type TextProps as RNTextProps, type StyleProp, type TextStyle } from 'react-native';
import { translateText, useLanguage } from '@/localization/languageStore';
import { useTheme } from '@/providers/ThemeProvider';
import { useReadingLineHeight, useReadingScale } from './ReadingScale';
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
  | 'brand'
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
  const language = useLanguage();
  const readingScale = useReadingScale();
  const readingLineHeight = useReadingLineHeight();
  const token = TYPOGRAPHY_SCALE[variant];
  const translatedChildren =
    language === 'en'
      ? React.Children.map(children, (child) =>
          typeof child === 'string' ? translateText(child, language) : child,
        )
      : children;
  const translatedLabel =
    language === 'en' && typeof rest.accessibilityLabel === 'string'
      ? { ...rest, accessibilityLabel: translateText(rest.accessibilityLabel, language) }
      : rest;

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
    <RNText
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={[
        {
          fontSize: token.fontSize * readingScale * fontScale,
          lineHeight: token.lineHeight * readingScale * fontScale * readingLineHeight,
          fontWeight: token.fontWeight,
          letterSpacing: token.letterSpacing,
          color: colorMap[tone],
          textAlign: align,
        },
        tabular ? TABULAR_NUMS_STYLE : undefined,
        style,
      ]}
      {...translatedLabel}
    >
      {translatedChildren}
    </RNText>
  );
}
