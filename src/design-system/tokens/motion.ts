/**
 * Shared motion durations (ms), cubic-bezier curves, and spring presets.
 * Includes unified V15 motion bands (micro, button, standard, screen, sheet)
 * alongside all 10 V5 domain motion families for 100% backward compatibility.
 */
export const MOTION_DURATION = {
  // Unified V15 motion bands
  micro: { min: 120, default: 140, max: 160 },
  button: { min: 150, default: 170, max: 200 },
  standard: { min: 220, default: 260, max: 300 },
  // Canonical V5/V15 domain families
  press: { min: 90, default: 120, max: 160 },
  select: { min: 160, default: 220, max: 280 },
  contentReveal: { min: 120, default: 180, max: 220 },
  accordion: { min: 240, default: 300, max: 380 },
  screen: { min: 280, default: 320, max: 380 },
  activeLens: { min: 350, default: 460, max: 550 },
  sheet: { min: 300, default: 360, max: 420 },
  reorderMatching: { min: 180, default: 240, max: 320 },
  success: { min: 350, default: 460, max: 600 },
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
  micro: { damping: 22, stiffness: 420, mass: 0.8 },
  button: { damping: 20, stiffness: 380, mass: 0.85 },
  gentle: { damping: 24, stiffness: 260, mass: 1 },
  sheet: { damping: 28, stiffness: 280, mass: 1 },
  snappy: { damping: 22, stiffness: 340, mass: 0.9 },
  reorder: { damping: 24, stiffness: 360, mass: 0.85 },
  brand: { damping: 18, stiffness: 120, mass: 0.9 },
} as const;

export const MOTION_TOKENS = {
  durations: MOTION_DURATION,
  easings: MOTION_EASING,
  springs: MOTION_SPRING,
  reducedMotionMaxMs: 120,
} as const;
