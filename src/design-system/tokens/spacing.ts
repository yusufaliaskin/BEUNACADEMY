import { Platform } from 'react-native';

/**
 * 4dp spacing rhythm (4, 8, 12, 16, 20, 24, 32, 40, 48 dp) and Figma reference dimensions.
 */
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  xxxxl: 40,
  xxxxxl: 48,
} as const;

/**
 * Semantic layout rhythm tokens built on top of SPACING so screens, cards,
 * headers, and sections stay visually consistent across phone and tablet viewports.
 */
export const LAYOUT_SPACING = {
  cardPadding: SPACING.lg,
  cardPaddingCompact: SPACING.md,
  cardGap: SPACING.md,
  sectionGap: SPACING.xxl,
  sectionGapCompact: SPACING.lg,
  sectionHeaderGap: SPACING.md,
  listRowGap: SPACING.sm,
  formFieldGap: SPACING.lg,
  screenTopGap: SPACING.md,
  heroGap: SPACING.xxxl,
  headerHeight: 56,
  headerHeightCompact: 48,
} as const;

export const MIN_TOUCH_TARGET = {
  ios: 44,
  android: 48,
} as const;

export function getMinTouchTarget(): number {
  return Platform.OS === 'android' ? MIN_TOUCH_TARGET.android : MIN_TOUCH_TARGET.ios;
}

export const FIGMA_REFERENCE = {
  baseWidth: 375,
  horizontalMargin: 20,
  controlBar: {
    width: 335,
    height: 52,
  },
  continueCard: {
    width: 335,
    height: 150,
  },
  railCourseCard: {
    width: 240,
    height: 230,
  },
} as const;

/**
 * Returns responsive horizontal padding:
 * 16dp (<360), 20dp (360-599), 24dp (600-839), 32dp (>=840).
 */
export function getHorizontalPadding(viewportWidth: number): number {
  if (viewportWidth < 360) return SPACING.lg;
  if (viewportWidth < 600) return SPACING.xl;
  if (viewportWidth < 840) return SPACING.xxl;
  return SPACING.xxxl;
}

/**
 * Computes bottom scroll padding so scrollable content clears floating/native tab bars + safe area.
 */
export function getScrollBottomPadding(tabBarHeight: number, safeBottomInset: number): number {
  return tabBarHeight + safeBottomInset + SPACING.xxl;
}
