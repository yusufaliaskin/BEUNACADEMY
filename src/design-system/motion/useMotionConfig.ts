import { useCallback, useMemo } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { MOTION_DURATION } from '@/design-system/tokens';
import {
  SPRING_PRESETS,
  createTimingConfig,
  getReducedMotionDuration,
  type MotionFamily,
} from './springs';

export interface UseMotionConfigOptions {
  /**
   * Optional override for deterministic testing or per-surface accessibility control.
   */
  reduceMotionOverride?: boolean;
  /**
   * When false, signals offscreen/backgrounded surfaces to pause ongoing animations.
   */
  active?: boolean;
}

export function useMotionConfig(options: UseMotionConfigOptions = {}) {
  const { reduceMotion: themeReduceMotion } = useTheme();
  const systemReducedMotion = useReducedMotion();
  const active = options.active ?? true;

  const reduceMotion =
    options.reduceMotionOverride ?? Boolean(themeReduceMotion || systemReducedMotion);

  const durationFor = useCallback(
    (family: MotionFamily): number => {
      if (reduceMotion) {
        return getReducedMotionDuration(family);
      }
      return MOTION_DURATION[family].default;
    },
    [reduceMotion],
  );

  const timingFor = useCallback(
    (family: MotionFamily) => {
      if (reduceMotion) {
        return { duration: getReducedMotionDuration(family) };
      }
      return createTimingConfig(family);
    },
    [reduceMotion],
  );

  return useMemo(
    () => ({
      reduceMotion,
      shouldPauseOffscreen: !active,
      durations: MOTION_DURATION,
      springs: SPRING_PRESETS,
      durationFor,
      timingFor,
    }),
    [reduceMotion, active, durationFor, timingFor],
  );
}
