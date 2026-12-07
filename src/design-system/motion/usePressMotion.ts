import { useCallback, useEffect } from 'react';
import {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SPRING_PRESETS, createTimingConfig } from './springs';
import { useMotionConfig } from './useMotionConfig';

export interface UsePressMotionOptions {
  pressedScale?: number;
  pressedOpacity?: number;
  disabled?: boolean;
  reduceMotionOverride?: boolean;
  /** Controls release curve: 'spring' gives tactile Apple-grade settle; 'timing' uses calibrated button duration. */
  releaseDriver?: 'spring' | 'timing';
}

/**
 * Interruptible press feedback hook (120–200ms) for tactile buttons, surfaces, and cards.
 * Uses a fast decelerating press-in and an interruptible spring release on press-out.
 * Disables scale travel when reduceMotion is active, preserving subtle opacity feedback.
 */
export function usePressMotion(options: UsePressMotionOptions = {}) {
  const {
    pressedScale = 0.975,
    pressedOpacity = 0.9,
    disabled = false,
    reduceMotionOverride,
    releaseDriver = 'spring',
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

    const timing = createTimingConfig('button', 'standard');
    scale.set(
      releaseDriver === 'spring'
        ? withSpring(1, SPRING_PRESETS.button)
        : withTiming(1, timing),
    );
    opacity.set(withTiming(1, timing));
  }, [opacity, reduceMotion, releaseDriver, scale]);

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
