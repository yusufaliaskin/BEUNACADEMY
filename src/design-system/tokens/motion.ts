/**
 * Shared motion durations (ms), cubic-bezier curves, and spring presets consumed by F1–F5.
 * Covers all 10 V5 motion presets defined in docs/master/09_MOTION_ADAPTIVE_UI.md.
 */
export const MOTION_DURATION = {
  press: { min: 90, default: 120, max: 160 },
  select: { min: 160, default: 220, max: 280 },
  contentReveal: { min: 180, default: 240, max: 300 },
  accordion: { min: 240, default: 320, max: 420 },
  screen: { min: 280, default: 360, max: 480 },
  activeLens: { min: 350, default: 460, max: 550 },
  sheet: { min: 300, default: 400, max: 550 },
  reorderMatching: { min: 180, default: 240, max: 320 },
  success: { min: 350, default: 500, max: 650 },
  progress: { min: 200, default: 260, max: 350 },
} as const;

export const MOTION_EASING = {
  standard: [0.2, 0, 0, 1] as const,
  decelerate: [0.23, 1, 0.32, 1] as const,
  accelerate: [0.4, 0, 1, 1] as const,
  inOut: [0.77, 0, 0.175, 1] as const,
  sheet: [0.32, 0.72, 0, 1] as const,
} as const;

export const MOTION_SPRING = {
  gentle: { damping: 24, stiffness: 260, mass: 1 },
  snappy: { damping: 22, stiffness: 340, mass: 0.9 },
  reorder: { damping: 24, stiffness: 360, mass: 0.85 },
  brand: { damping: 18, stiffness: 120, mass: 0.9 },
} as const;
