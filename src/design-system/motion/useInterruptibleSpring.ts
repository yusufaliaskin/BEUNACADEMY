import { useCallback, useEffect, useRef } from 'react';
import {
  cancelAnimation,
  useSharedValue,
  withSpring,
  type SharedValue,
  type WithSpringConfig,
} from 'react-native-reanimated';
import { SPRING_PRESETS, type SpringPresetName } from './springs';
import { useMotionConfig } from './useMotionConfig';

export interface UseInterruptibleSpringOptions {
  preset?: SpringPresetName;
  springConfig?: WithSpringConfig;
  reduceMotionOverride?: boolean;
  /**
   * Offscreen pause support: cancels running animations while false.
   */
  active?: boolean;
}

export interface UseInterruptibleSpringResult {
  readonly sharedValue: SharedValue<number>;
  readonly cancel: () => void;
}

/**
 * UI-thread spring driver that cancels any in-flight animation before retargeting.
 * Guarantees latest-target-wins on rapid consecutive taps and collapses travel under reduceMotion.
 */
export function useInterruptibleSpring(
  target: number,
  options: UseInterruptibleSpringOptions = {},
): UseInterruptibleSpringResult {
  const {
    preset = 'activeLens',
    springConfig,
    reduceMotionOverride,
    active = true,
  } = options;
  const { reduceMotion, shouldPauseOffscreen } = useMotionConfig({
    reduceMotionOverride,
    active,
  });

  const sharedValue = useSharedValue(target);
  const lastTargetRef = useRef(target);

  useEffect(() => {
    if (shouldPauseOffscreen) {
      cancelAnimation(sharedValue);
      return;
    }

    if (lastTargetRef.current === target) {
      return;
    }
    lastTargetRef.current = target;

    cancelAnimation(sharedValue);

    if (reduceMotion) {
      sharedValue.value = target;
      return;
    }

    sharedValue.value = withSpring(target, springConfig ?? SPRING_PRESETS[preset]);
  }, [target, preset, springConfig, reduceMotion, shouldPauseOffscreen, sharedValue]);

  useEffect(() => {
    return () => {
      cancelAnimation(sharedValue);
    };
  }, [sharedValue]);

  const cancel = useCallback(() => {
    cancelAnimation(sharedValue);
  }, [sharedValue]);

  return {
    sharedValue,
    cancel,
  };
}
