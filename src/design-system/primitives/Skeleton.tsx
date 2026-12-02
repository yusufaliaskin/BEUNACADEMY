import React from 'react';
import { View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS } from '@/design-system/tokens';

export interface SkeletonProps {
  width?: DimensionValue;
  height: number;
  radius?: number;
  /**
   * Optional subtle shimmer flag. Automatically pauses when offscreen (active=false)
   * or when Reduce Motion is enabled.
   */
  animated?: boolean;
  /**
   * Offscreen pause control: set false when outside viewport to stop shimmer activity.
   */
  active?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Calm non-flashing geometry placeholder matching card/control dimensions.
 * Automatically disables shimmer animation when offscreen (active=false) or under Reduce Motion.
 */
export function Skeleton({
  width = '100%',
  height,
  radius = RADIUS.md,
  animated = false,
  active = true,
  style,
  testID,
}: SkeletonProps) {
  const { colors, reduceMotion } = useTheme();
  const isShimmerActive = Boolean(animated && active && !reduceMotion);

  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      accessibilityState={{ busy: isShimmerActive }}
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: colors.surfaceMuted,
          opacity: isShimmerActive ? 0.82 : 1,
        },
        style,
      ]}
    />
  );
}
