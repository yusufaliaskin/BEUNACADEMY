import { useCallback, useEffect } from 'react';
import {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { createTimingConfig } from './springs';
import { useMotionConfig } from './useMotionConfig';

export interface UsePressMotionOptions {
  pressedScale?: number;
  pressedOpacity?: number;
  disabled?: boolean;
  reduceMotionOverride?: boolean;
}

/**
 * Interruptible 90-160ms press feedback hook for tactile surfaces and cards.
 * Disables scale travel when reduceMotion is active, preserving subtle opacity feedback.
 */
export function usePressMotion(options: UsePressMotionOptions = {}) {
  const {
    pressedScale = 0.97,
    pressedOpacity = 0.88,
    disabled = false,
    reduceMotionOverride,
  } = options;

  const { reduceMotion } = useMotionConfig({ reduceMotionOverride });
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const onPressIn = useCallback(() => {
    if (disabled) return;
    cancelAnimation(scale);
    cancelAnimation(opacity);

    if (reduceMotion) {
      scale.set(1);
      opacity.set(pressedOpacity);
      return;
    }

    const timing = createTimingConfig('press', 'decelerate');
    scale.set(withTiming(pressedScale, timing));
    opacity.set(withTiming(pressedOpacity, timing));
  }, [disabled, opacity, pressedOpacity, pressedScale, reduceMotion, scale]);

  const onPressOut = useCallback(() => {
    cancelAnimation(scale);
    cancelAnimation(opacity);

    if (reduceMotion) {
      scale.set(1);
      opacity.set(1);
      return;
    }

    const timing = createTimingConfig('press', 'standard');
    scale.set(withTiming(1, timing));
    opacity.set(withTiming(1, timing));
  }, [opacity, reduceMotion, scale]);

  useEffect(() => {
    return () => {
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [opacity, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  return {
    scale,
    opacity,
    animatedStyle,
    onPressIn,
    onPressOut,
  };
}
