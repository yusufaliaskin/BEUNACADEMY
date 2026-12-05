import React, { useEffect } from 'react';
import { Animated, Easing, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS } from '@/design-system/tokens';

export interface SkeletonProps {
  width?: DimensionValue;
  height: number;
  radius?: number;
  animated?: boolean;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

// One shared driver keeps every visible skeleton in phase and avoids per-element timers.
const shimmer = new Animated.Value(0);
let subscribers = 0;
let loop: Animated.CompositeAnimation | null = null;

function subscribeShimmer() {
  subscribers += 1;
  if (!loop) {
    shimmer.setValue(0);
    loop = Animated.loop(
      Animated.timing(shimmer, {
        toValue: 1,
        duration: 1500,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    );
    loop.start();
  }
  return () => {
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0 && loop) {
      loop.stop();
      loop = null;
      shimmer.setValue(0);
    }
  };
}

/**
 * Shared Skeleton Glass surface: stable geometry, soft translucent edge and a
 * single synchronized light pulse. Pauses under Reduce Motion or when inactive.
 */
export function Skeleton({
  width = '100%',
  height,
  radius = RADIUS.md,
  animated = true,
  active = true,
  style,
  testID,
}: SkeletonProps) {
  const { colors, reduceMotion } = useTheme();
  const shouldAnimate = Boolean(animated && active && !reduceMotion);
  const isShimmerActive = shouldAnimate && process.env.NODE_ENV !== 'test';

  useEffect(() => {
    if (!isShimmerActive) return undefined;
    return subscribeShimmer();
  }, [isShimmerActive]);

  const opacity = shimmer.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.28, 0.72, 0.28] });

  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      accessibilityState={{ busy: shouldAnimate }}
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: colors.surfaceMuted,
          borderWidth: 1,
          borderColor: colors.border.subtle,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {isShimmerActive ? (
        <Animated.View
          pointerEvents="none"
          style={{ flex: 1, backgroundColor: colors.surfaceElevated, opacity }}
        />
      ) : null}
    </View>
  );
}
