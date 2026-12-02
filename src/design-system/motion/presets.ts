import { MOTION_DURATION, MOTION_EASING } from '@/design-system/tokens';
import { SPRING_PRESETS, type MotionFamily } from './springs';

export type MotionPresetName =
  | 'press'
  | 'focusSelect'
  | 'contentReveal'
  | 'nativeStack'
  | 'sheetDialog'
  | 'accordion'
  | 'tabLens'
  | 'reorderMatching'
  | 'success'
  | 'progress';

export interface MotionPresetDefinition {
  readonly id: MotionPresetName;
  readonly family: MotionFamily;
  readonly driver: 'timing' | 'spring' | 'platform-native';
  readonly durationRangeMs: readonly [number, number];
  readonly defaultDurationMs: number;
  readonly easing?: keyof typeof MOTION_EASING;
  readonly springPreset?: keyof typeof SPRING_PRESETS;
  readonly interruptible: boolean;
  readonly reducedMotionBehavior: 'opacity-only' | 'instant' | 'short-fade' | 'static' | 'system';
}

/**
 * Canonical 10 V5 Motion Presets locked to docs/master/09_MOTION_ADAPTIVE_UI.md.
 * All F3–F5 screens consume these presets through src/design-system/motion/.
 */
export const MOTION_PRESETS: Record<MotionPresetName, MotionPresetDefinition> = {
  press: {
    id: 'press',
    family: 'press',
    driver: 'timing',
    durationRangeMs: [90, 140],
    defaultDurationMs: MOTION_DURATION.press.default,
    easing: 'decelerate',
    interruptible: true,
    reducedMotionBehavior: 'opacity-only',
  },
  focusSelect: {
    id: 'focusSelect',
    family: 'select',
    driver: 'timing',
    durationRangeMs: [160, 260],
    defaultDurationMs: MOTION_DURATION.select.default,
    easing: 'standard',
    interruptible: true,
    reducedMotionBehavior: 'short-fade',
  },
  contentReveal: {
    id: 'contentReveal',
    family: 'contentReveal',
    driver: 'timing',
    durationRangeMs: [180, 300],
    defaultDurationMs: MOTION_DURATION.contentReveal.default,
    easing: 'decelerate',
    interruptible: true,
    reducedMotionBehavior: 'short-fade',
  },
  nativeStack: {
    id: 'nativeStack',
    family: 'screen',
    driver: 'platform-native',
    durationRangeMs: [280, 420],
    defaultDurationMs: MOTION_DURATION.screen.default,
    easing: 'standard',
    interruptible: true,
    reducedMotionBehavior: 'system',
  },
  sheetDialog: {
    id: 'sheetDialog',
    family: 'sheet',
    driver: 'spring',
    durationRangeMs: [300, 500],
    defaultDurationMs: MOTION_DURATION.sheet.default,
    easing: 'sheet',
    springPreset: 'gentle',
    interruptible: true,
    reducedMotionBehavior: 'short-fade',
  },
  accordion: {
    id: 'accordion',
    family: 'accordion',
    driver: 'timing',
    durationRangeMs: [240, 380],
    defaultDurationMs: MOTION_DURATION.accordion.default,
    easing: 'standard',
    interruptible: true,
    reducedMotionBehavior: 'instant',
  },
  tabLens: {
    id: 'tabLens',
    family: 'activeLens',
    driver: 'spring',
    durationRangeMs: [350, 550],
    defaultDurationMs: MOTION_DURATION.activeLens.default,
    springPreset: 'activeLens',
    interruptible: true,
    reducedMotionBehavior: 'instant',
  },
  reorderMatching: {
    id: 'reorderMatching',
    family: 'reorderMatching',
    driver: 'spring',
    durationRangeMs: [180, 320],
    defaultDurationMs: MOTION_DURATION.reorderMatching.default,
    springPreset: 'reorder',
    interruptible: true,
    reducedMotionBehavior: 'instant',
  },
  success: {
    id: 'success',
    family: 'success',
    driver: 'timing',
    durationRangeMs: [350, 600],
    defaultDurationMs: MOTION_DURATION.success.default,
    easing: 'decelerate',
    interruptible: true,
    reducedMotionBehavior: 'static',
  },
  progress: {
    id: 'progress',
    family: 'progress',
    driver: 'timing',
    durationRangeMs: [200, 350],
    defaultDurationMs: MOTION_DURATION.progress.default,
    easing: 'standard',
    interruptible: true,
    reducedMotionBehavior: 'instant',
  },
} as const;

export const MOTION_PRESET_NAMES = Object.keys(MOTION_PRESETS) as readonly MotionPresetName[];
