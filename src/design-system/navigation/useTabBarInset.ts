import { useMemo } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { getScrollBottomPadding, SPACING } from '@/design-system/tokens';

export const FLOATING_TAB_BAR_HEIGHT = 64;
export const FLOATING_TAB_BAR_SHORT_HEIGHT = 52;
export const FLOATING_TAB_BAR_BOTTOM_OFFSET = SPACING.md;
export const IOS_STANDARD_TAB_BAR_HEIGHT = 49;

export interface TabBarInsetMetrics {
  readonly tabBarHeight: number;
  readonly safeBottomInset: number;
  readonly scrollBottomPadding: number;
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
    const safeBottomInset = insets.bottom;
    const tabBarHeight =
      Platform.OS === 'ios'
        ? IOS_STANDARD_TAB_BAR_HEIGHT
        : isMediumOrLarger
          ? 0
          : isShortLandscape
            ? FLOATING_TAB_BAR_SHORT_HEIGHT + SPACING.xs
            : FLOATING_TAB_BAR_HEIGHT + FLOATING_TAB_BAR_BOTTOM_OFFSET;

    return {
      tabBarHeight,
      safeBottomInset,
      scrollBottomPadding: getScrollBottomPadding(tabBarHeight, safeBottomInset),
    };
  }, [insets.bottom, isMediumOrLarger, isShortLandscape]);
}
