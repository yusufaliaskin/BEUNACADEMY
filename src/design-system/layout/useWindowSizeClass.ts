import { useCallback, useMemo, useState } from 'react';
import { useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { FIGMA_REFERENCE, LAYOUT_SPACING, SPACING } from '@/design-system/tokens/spacing';

export type WindowSizeClass =
  | 'compact-narrow'
  | 'compact'
  | 'medium'
  | 'expanded'
  | 'large';

export type AdaptiveNavigationMode = 'bottom-tabs' | 'rail' | 'sidebar';

/** Fit cards to the measured content area, including the space used by navigation. */
export function getFittingGridColumns(contentWidth: number, maxColumns: number, fontScale: number): number {
  const minCardWidth = (FIGMA_REFERENCE.railCourseCard.width - 2 * LAYOUT_SPACING.cardPaddingCompact)
    * Math.max(1, Number.isFinite(fontScale) ? fontScale : 1);
  return Math.max(1, Math.min(maxColumns, Math.floor((Math.max(0, contentWidth) + SPACING.md) / (minCardWidth + SPACING.md))));
}

export function useMeasuredGridColumns(maxColumns: number, fontScale: number) {
  const [contentWidth, setContentWidth] = useState(0);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setContentWidth(event.nativeEvent.layout.width);
  }, []);
  return { columns: getFittingGridColumns(contentWidth, maxColumns, fontScale), onLayout };
}

export interface AdaptiveLayoutMetrics {
  readonly sizeClass: WindowSizeClass;
  readonly width: number;
  readonly height: number;
  readonly fontScale: number;
  readonly isNarrow: boolean;
  readonly isCompact: boolean;
  readonly isMediumOrLarger: boolean;
  readonly isExpandedOrLarger: boolean;
  readonly isShortLandscape: boolean;
  readonly supportsTwoPane: boolean;
  readonly gutter: 16 | 20 | 24 | 32;
  readonly columns: number;
  readonly navigationMode: AdaptiveNavigationMode;
  readonly readingMaxWidth: number;
  readonly authFormMaxWidth: number;
  readonly dialogMaxWidth: number;
  readonly quizMaxWidth: number;
  readonly contentMaxWidth: number | undefined;
}

const WINDOW_BREAKPOINTS = {
  compactNarrowMax: 359,
  compactMax: 599,
  mediumMax: 839,
  expandedMax: 1199,
  shortLandscapeMaxHeight: 480,
} as const;

const ADAPTIVE_MAX_WIDTHS = {
  reading: 720,
  authForm: 420,
  dialog: 520,
  quiz: 720,
  mediumContent: 760,
  expandedContent: 1040,
  largeContent: 1160,
} as const;

/**
 * Maps available window width (dp/pt) to the 5 V2 adaptive window size classes.
 */
export function getWindowSizeClass(width: number): WindowSizeClass {
  if (width < 360) return 'compact-narrow';
  if (width < 600) return 'compact';
  if (width < 840) return 'medium';
  if (width < 1200) return 'expanded';
  return 'large';
}

/**
 * Computes V2 adaptive layout metrics from live window dimensions and fontScale.
 */
export function getAdaptiveLayoutMetrics(
  width: number,
  height: number,
  fontScale = 1,
): AdaptiveLayoutMetrics {
  const safeWidth = Math.max(0, width);
  const safeHeight = Math.max(0, height);
  const safeFontScale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  const sizeClass = getWindowSizeClass(safeWidth);

  const gutter: 16 | 20 | 24 | 32 =
    sizeClass === 'compact-narrow'
      ? 16
      : sizeClass === 'compact'
        ? 20
        : sizeClass === 'medium'
          ? 24
          : 32;

  const baseColumns =
    sizeClass === 'compact-narrow' || sizeClass === 'compact'
      ? 1
      : sizeClass === 'medium'
        ? 2
        : sizeClass === 'expanded'
          ? 3
          : 4;

  const columns =
    safeFontScale >= 1.35 ? Math.max(1, baseColumns - 1) : baseColumns;

  const isShortLandscape =
    safeHeight > 0 &&
    safeHeight < WINDOW_BREAKPOINTS.shortLandscapeMaxHeight &&
    safeWidth > safeHeight;

  const navigationMode: AdaptiveNavigationMode =
    safeWidth >= 840 && !isShortLandscape
      ? 'sidebar'
      : safeWidth >= 600
        ? 'rail'
        : 'bottom-tabs';

  const supportsTwoPane = safeWidth >= 840 && !isShortLandscape;

  const contentMaxWidth =
    sizeClass === 'large'
      ? ADAPTIVE_MAX_WIDTHS.largeContent
      : sizeClass === 'expanded'
        ? ADAPTIVE_MAX_WIDTHS.expandedContent
        : sizeClass === 'medium'
          ? ADAPTIVE_MAX_WIDTHS.mediumContent
          : undefined;

  return {
    sizeClass,
    width: safeWidth,
    height: safeHeight,
    fontScale: safeFontScale,
    isNarrow: sizeClass === 'compact-narrow',
    isCompact: sizeClass === 'compact-narrow' || sizeClass === 'compact',
    isMediumOrLarger: safeWidth >= 600,
    isExpandedOrLarger: safeWidth >= 840,
    isShortLandscape,
    supportsTwoPane,
    gutter,
    columns,
    navigationMode,
    readingMaxWidth: ADAPTIVE_MAX_WIDTHS.reading,
    authFormMaxWidth: ADAPTIVE_MAX_WIDTHS.authForm,
    dialogMaxWidth: ADAPTIVE_MAX_WIDTHS.dialog,
    quizMaxWidth: ADAPTIVE_MAX_WIDTHS.quiz,
    contentMaxWidth,
  };
}

/**
 * React hook returning live V2 adaptive layout metrics driven by useWindowDimensions().
 */
export function useWindowSizeClass(): AdaptiveLayoutMetrics {
  const { width, height, fontScale } = useWindowDimensions();
  return useMemo(
    () => getAdaptiveLayoutMetrics(width, height, fontScale),
    [width, height, fontScale],
  );
}
