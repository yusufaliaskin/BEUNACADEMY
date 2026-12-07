import { useMemo } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { getScrollBottomPadding, SPACING } from '@/design-system/tokens';

export const FLOATING_TAB_BAR_HEIGHT = 60;
export const FLOATING_TAB_BAR_SHORT_HEIGHT = 52;
export const FLOATING_TAB_BAR_BOTTOM_OFFSET = SPACING.md;
export const IOS_STANDARD_TAB_BAR_HEIGHT = 49;

export interface FloatingTabBarGeometry {
  readonly capsuleHeight: number;
  readonly bottomMargin: number;
  readonly bottomPadding: number;
  readonly visualFootprint: number;
  readonly tabBarHeight: number;
  readonly scrollBottomPadding: number;
  readonly nonScrollBottomPadding: number;
}

export interface TabBarInsetMetrics {
  readonly tabBarHeight: number;
  readonly safeBottomInset: number;
  readonly visualFootprint: number;
  readonly scrollBottomPadding: number;
  readonly nonScrollBottomPadding: number;
}

/**
 * Single source of truth for floating tab bar vertical geometry and bottom clearance.
 * Shared by FloatingCapsuleTabBar, useTabBarInset, and Screen so scrollable content
 * always scrolls 100% above the tab bar across gesture (24dp) and 3-button (48dp) insets.
 */
export function getFloatingTabBarMetrics(input: {
  safeBottomInset: number;
  isShortLandscape: boolean;
  isMediumOrLarger: boolean;
  os?: string;
}): FloatingTabBarGeometry {
  const safeBottom = Math.max(0, input.safeBottomInset);
  const os = input.os ?? Platform.OS;

  if (os === 'ios') {
    const tabBarHeight = IOS_STANDARD_TAB_BAR_HEIGHT;
    const visualFootprint = tabBarHeight + safeBottom;
    return {
      capsuleHeight: tabBarHeight,
      bottomMargin: 0,
      bottomPadding: safeBottom,
      visualFootprint,
      tabBarHeight,
      scrollBottomPadding: getScrollBottomPadding(tabBarHeight, safeBottom),
      nonScrollBottomPadding: visualFootprint + SPACING.md,
    };
  }

  if (input.isMediumOrLarger) {
    return {
      capsuleHeight: 0,
      bottomMargin: 0,
      bottomPadding: safeBottom,
      visualFootprint: 0,
      tabBarHeight: 0,
      scrollBottomPadding: getScrollBottomPadding(0, safeBottom),
      nonScrollBottomPadding: safeBottom,
    };
  }

  const capsuleHeight = input.isShortLandscape
    ? FLOATING_TAB_BAR_SHORT_HEIGHT
    : FLOATING_TAB_BAR_HEIGHT;
  const bottomMargin =
    safeBottom > 0
      ? input.isShortLandscape
        ? SPACING.xs
        : SPACING.sm
      : input.isShortLandscape
        ? SPACING.xs
        : FLOATING_TAB_BAR_BOTTOM_OFFSET;
  const bottomPadding = safeBottom + bottomMargin;
  const visualFootprint = capsuleHeight + bottomPadding;
  // Reserve capsule + standard breathing offset before adding safe area + scroll clearance (SPACING.xxl = 24dp).
  const tabBarHeight = input.isShortLandscape
    ? FLOATING_TAB_BAR_SHORT_HEIGHT + SPACING.xs
    : FLOATING_TAB_BAR_HEIGHT + FLOATING_TAB_BAR_BOTTOM_OFFSET;
  const scrollBottomPadding = Math.max(
    getScrollBottomPadding(tabBarHeight, safeBottom),
    visualFootprint + SPACING.xxl,
  );
  const nonScrollBottomPadding = visualFootprint + SPACING.md;

  return {
    capsuleHeight,
    bottomMargin,
    bottomPadding,
    visualFootprint,
    tabBarHeight,
    scrollBottomPadding,
    nonScrollBottomPadding,
  };
}

/**
 * Computes consistent bottom scroll padding so scrollable tab content clears
 * both the floating Android/Web capsule or iOS native tab bar and device safe area.
 * Returns 0 tabBarHeight on Android/Web medium+ windows where AdaptiveNavigationRail replaces the bottom bar.
 */
export function useTabBarInset(): TabBarInsetMetrics {
  const insets = useSafeAreaInsets();
  const { isMediumOrLarger, isShortLandscape } = useWindowSizeClass();

  return useMemo(() => {
    const safeBottomInset = Math.max(0, insets.bottom);
    const geometry = getFloatingTabBarMetrics({
      safeBottomInset,
      isShortLandscape,
      isMediumOrLarger,
      os: Platform.OS,
    });

    return {
      tabBarHeight: geometry.tabBarHeight,
      safeBottomInset,
      visualFootprint: geometry.visualFootprint,
      scrollBottomPadding: geometry.scrollBottomPadding,
      nonScrollBottomPadding: geometry.nonScrollBottomPadding,
    };
  }, [insets.bottom, isMediumOrLarger, isShortLandscape]);
}
