import { Easing, type WithSpringConfig, type WithTimingConfig } from 'react-native-reanimated';
import { MOTION_DURATION, MOTION_EASING, MOTION_SPRING } from '@/design-system/tokens';

export type MotionFamily = keyof typeof MOTION_DURATION;

export const MOTION_FAMILIES = MOTION_DURATION;

export type SpringPresetName =
  | 'micro'
  | 'button'
  | 'gentle'
  | 'sheet'
  | 'snappy'
  | 'activeLens'
  | 'reorder'
  | 'brand';

export const SPRING_PRESETS: Record<SpringPresetName, WithSpringConfig> = {
  micro: {
    damping: MOTION_SPRING.micro.damping,
    stiffness: MOTION_SPRING.micro.stiffness,
    mass: MOTION_SPRING.micro.mass,
  },
  button: {
    damping: MOTION_SPRING.button.damping,
    stiffness: MOTION_SPRING.button.stiffness,
    mass: MOTION_SPRING.button.mass,
  },
  gentle: {
    damping: MOTION_SPRING.gentle.damping,
    stiffness: MOTION_SPRING.gentle.stiffness,
    mass: MOTION_SPRING.gentle.mass,
  },
  sheet: {
    // Critically damped Apple-grade sheet settle inside 300–420ms without rubbery bounce
    damping: MOTION_SPRING.sheet.damping,
    stiffness: MOTION_SPRING.sheet.stiffness,
    mass: MOTION_SPRING.sheet.mass,
  },
  snappy: {
    damping: MOTION_SPRING.snappy.damping,
    stiffness: MOTION_SPRING.snappy.stiffness,
    mass: MOTION_SPRING.snappy.mass,
  },
  activeLens: {
    // Low overshoot, smooth settle inside 350-550ms window
    damping: 26,
    stiffness: 290,
    mass: 0.95,
  },
  reorder: {
    // Immediate snap/rollback for quiz ordering & matching (180-320ms settle)
    damping: MOTION_SPRING.reorder.damping,
    stiffness: MOTION_SPRING.reorder.stiffness,
    mass: MOTION_SPRING.reorder.mass,
  },
  brand: {
    // Soft, slightly overshooting settle for the cinematic splash logo.
    damping: MOTION_SPRING.brand.damping,
    stiffness: MOTION_SPRING.brand.stiffness,
    mass: MOTION_SPRING.brand.mass,
  },
};

export function createTimingConfig(
  family: MotionFamily,
  curve: keyof typeof MOTION_EASING = 'standard',
): WithTimingConfig {
  const [x1, y1, x2, y2] = MOTION_EASING[curve];
  const easingFn =
    typeof Easing?.bezier === 'function' ? Easing.bezier(x1, y1, x2, y2) : undefined;
  return {
    duration: MOTION_DURATION[family].default,
    ...(easingFn ? { easing: easingFn } : {}),
  };
}

export function getReducedMotionDuration(family: MotionFamily): number {
  if (family === 'press' || family === 'micro' || family === 'button') return 0;
  return Math.min(120, MOTION_DURATION[family].min);
}
