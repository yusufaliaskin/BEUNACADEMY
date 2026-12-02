import { useEffect, useRef } from 'react';
import {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { createTimingConfig, getReducedMotionDuration } from './springs';
import { useMotionConfig } from './useMotionConfig';

export interface UseContentRevealOptions {
  enabled?: boolean;
  slideOffset?: number;
  reduceMotionOverride?: boolean;
  active?: boolean;
}

/**
 * V5 `contentReveal` preset (180–300ms): single-shot fade + subtle 4–10dp translate.
 * Collapses translate under Reduce Motion and pauses/cancels on unmount or offscreen.
 */
export function useContentRevealMotion(options: UseContentRevealOptions = {}) {
  const {
    enabled = true,
    slideOffset = 6,
    reduceMotionOverride,
    active = true,
  } = options;
  const { reduceMotion, shouldPauseOffscreen } = useMotionConfig({
    reduceMotionOverride,
    active,
  });

  const hasRevealedRef = useRef(false);
  const opacity = useSharedValue(enabled ? 0 : 1);
  const translateY = useSharedValue(enabled && !reduceMotion ? slideOffset : 0);

  useEffect(() => {
    if (!enabled) {
      opacity.set(1);
      translateY.set(0);
      return;
    }
    if (shouldPauseOffscreen) {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
      return;
    }
    if (hasRevealedRef.current) {
      return;
    }
    hasRevealedRef.current = true;

    cancelAnimation(opacity);
    cancelAnimation(translateY);

    if (reduceMotion) {
      translateY.set(0);
      opacity.set(withTiming(1, { duration: getReducedMotionDuration('contentReveal') }));
      return;
    }

    const timing = createTimingConfig('contentReveal', 'decelerate');
    opacity.set(withTiming(1, timing));
    translateY.set(withTiming(0, timing));
  }, [enabled, opacity, reduceMotion, shouldPauseOffscreen, slideOffset, translateY]);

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

  return { opacity, translateY, animatedStyle };
}

export interface UseAccordionMotionOptions {
  reduceMotionOverride?: boolean;
  active?: boolean;
}

/**
 * V5 `accordion` preset (240–380ms): interruptible expand/collapse progress (0..1)
 * and chevron rotation style. Rapid toggles cancel previous motion immediately.
 */
export function useAccordionMotion(expanded: boolean, options: UseAccordionMotionOptions = {}) {
  const { reduceMotionOverride, active = true } = options;
  const { reduceMotion, shouldPauseOffscreen } = useMotionConfig({
    reduceMotionOverride,
    active,
  });
  const progress = useSharedValue(expanded ? 1 : 0);

  useEffect(() => {
    if (shouldPauseOffscreen) {
      cancelAnimation(progress);
      return;
    }
    cancelAnimation(progress);
    const target = expanded ? 1 : 0;
    if (reduceMotion) {
      progress.set(target);
      return;
    }
    progress.set(withTiming(target, createTimingConfig('accordion', 'standard')));
  }, [expanded, progress, reduceMotion, shouldPauseOffscreen]);

  useEffect(() => {
    return () => {
      cancelAnimation(progress);
    };
  }, [progress]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${progress.value * 180}deg` }],
  }));

  return { progress, chevronStyle };
}

export interface UseProgressMotionOptions {
  reduceMotionOverride?: boolean;
  active?: boolean;
}

/**
 * V5 `progress` preset (200–350ms): smooth UI-thread interpolation between real
 * progress values (0..100). Cancels in-flight animations on rapid updates.
 */
export function useProgressMotion(value: number, options: UseProgressMotionOptions = {}) {
  const { reduceMotionOverride, active = true } = options;
  const { reduceMotion, shouldPauseOffscreen } = useMotionConfig({
    reduceMotionOverride,
    active,
  });
  const clamped = Math.max(0, Math.min(100, value));
  const animatedValue = useSharedValue(clamped);

  useEffect(() => {
    if (shouldPauseOffscreen) {
      cancelAnimation(animatedValue);
      return;
    }
    cancelAnimation(animatedValue);
    if (reduceMotion) {
      animatedValue.set(clamped);
      return;
    }
    animatedValue.set(withTiming(clamped, createTimingConfig('progress', 'standard')));
  }, [animatedValue, clamped, reduceMotion, shouldPauseOffscreen]);

  useEffect(() => {
    return () => {
      cancelAnimation(animatedValue);
    };
  }, [animatedValue]);

  return { animatedValue };
}
