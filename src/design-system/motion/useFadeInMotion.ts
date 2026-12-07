import { useCallback, useEffect } from 'react';
import {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useMotionConfig } from './useMotionConfig';

/**
 * UI-thread, time-based fade-in (e.g. remote cover images). Frame-rate independent,
 * interruptible, and collapses to an instant reveal under Reduce Motion.
 * `resetKey` restarts the fade when the underlying source changes.
 */
export function useFadeInMotion(resetKey?: string | number | null) {
  const { reduceMotion, timingFor } = useMotionConfig();
  const opacity = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(opacity);
    opacity.set(0);
    return () => cancelAnimation(opacity);
  }, [opacity, resetKey]);

  const reveal = useCallback(() => {
    cancelAnimation(opacity);
    if (reduceMotion) {
      opacity.set(1);
      return;
    }
    opacity.set(withTiming(1, timingFor('contentReveal')));
  }, [opacity, reduceMotion, timingFor]);

  const hide = useCallback(() => {
    cancelAnimation(opacity);
    opacity.set(0);
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return { opacity, animatedStyle, reveal, hide };
}
