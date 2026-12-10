export {
  MOTION_FAMILIES,
  SPRING_PRESETS,
  createTimingConfig,
  getReducedMotionDuration,
  type MotionFamily,
  type SpringPresetName,
} from './springs';
export {
  MOTION_PRESETS,
  MOTION_PRESET_NAMES,
  type MotionPresetDefinition,
  type MotionPresetName,
} from './presets';
export { useMotionConfig, type UseMotionConfigOptions } from './useMotionConfig';
export {
  useInterruptibleSpring,
  type UseInterruptibleSpringOptions,
  type UseInterruptibleSpringResult,
} from './useInterruptibleSpring';
export { usePressMotion, type UsePressMotionOptions } from './usePressMotion';
export {
  useContentRevealMotion,
  useAccordionMotion,
  useProgressMotion,
  type UseContentRevealOptions,
  type UseAccordionMotionOptions,
  type UseProgressMotionOptions,
} from './usePresetMotions';
export { useFadeInMotion } from './useFadeInMotion';
export { AnimatedPresence, type AnimatedPresenceProps } from './AnimatedPresence';
export { StaggeredListEntrance, type StaggeredListEntranceProps } from './StaggeredListEntrance';
