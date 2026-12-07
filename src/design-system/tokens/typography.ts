import type { TextStyle } from 'react-native';

export type TypographyVariant =
  | 'display'
  | 'pageTitle'
  | 'screenTitle'
  | 'sectionTitle'
  | 'cardTitle'
  | 'body'
  | 'bodySmall'
  | 'label'
  | 'button'
  | 'caption'
  | 'metadata';

export interface TypographyToken {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: TextStyle['fontWeight'];
  readonly letterSpacing?: number;
}

/**
 * Platform-native typography scale.
 * Uses system fonts (SF Pro on iOS, Roboto on Android) so no unlicensed font files are bundled.
 * Supports Turkish diacritics (Ğğ, İı, Öö, Şş, Üü, Çç) and up to 200% dynamic font scaling.
 */
export const TYPOGRAPHY_SCALE: Record<TypographyVariant, TypographyToken> = {
  display: {
    fontSize: 32,
    lineHeight: 42,
    fontWeight: '700',
    letterSpacing: -0.45,
  },
  pageTitle: {
    fontSize: 26,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  screenTitle: {
    fontSize: 26,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  sectionTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  cardTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  body: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '400',
    letterSpacing: 0,
  },
  bodySmall: {
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '400',
    letterSpacing: 0,
  },
  label: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: 0,
  },
  button: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  caption: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  metadata: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.15,
  },
} as const;

export const MAX_FONT_SIZE_MULTIPLIER = 2.0;

export const TABULAR_NUMS_STYLE: Pick<TextStyle, 'fontVariant'> = {
  fontVariant: ['tabular-nums'],
};
