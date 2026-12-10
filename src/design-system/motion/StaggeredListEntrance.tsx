import React, { useEffect, useRef } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { createTimingConfig, getReducedMotionDuration } from './springs';
import { useMotionConfig } from './useMotionConfig';

export interface StaggeredListEntranceProps {
  index: number;
  children: React.ReactNode;
  staggerMs?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const DEFAULT_STAGGER_MS = 40;
const MAX_STAGGER_ITEMS = 12;

/**
 * Lightweight staggered fade-in + translateY for list items.
 * Each item animates once on mount with a delay proportional to its index,
 * capped at MAX_STAGGER_ITEMS to avoid long cumulative delays on large lists.
 * Collapses to a short opacity-only reveal under Reduce Motion.
 */
export function StaggeredListEntrance({
  index,
  children,
  staggerMs = DEFAULT_STAGGER_MS,
  style,
  testID,
}: StaggeredListEntranceProps) {
  const { reduceMotion } = useMotionConfig();
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(reduceMotion ? 0 : 8);
  const hasAnimatedRef = useRef(false);

  useEffect(() => {
    if (hasAnimatedRef.current) return;
    hasAnimatedRef.current = true;

    const cappedDelay = Math.min(index, MAX_STAGGER_ITEMS) * staggerMs;

    if (reduceMotion) {
      const timer = setTimeout(() => {
        opacity.value = withTiming(1, { duration: getReducedMotionDuration('contentReveal') });
      }, cappedDelay);
      return () => clearTimeout(timer);
    }

    const timer = setTimeout(() => {
      const timing = createTimingConfig('contentReveal', 'decelerate');
      opacity.value = withTiming(1, timing);
      translateY.value = withTiming(0, timing);
    }, cappedDelay);

    return () => clearTimeout(timer);
  }, [index, staggerMs, reduceMotion, opacity, translateY]);

  useEffect(() => {
    return () => {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
    };
  }, [opacity, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <Animated.View testID={testID} style={[animatedStyle, style]}>
      {children}
    </Animated.View>
  );
}
