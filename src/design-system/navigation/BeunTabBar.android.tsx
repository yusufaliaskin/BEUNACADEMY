import React from 'react';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { FloatingCapsuleTabBar } from './FloatingCapsuleTabBar';

/**
 * Android floating capsule tab bar with measured active-tab lens.
 *
 * Uses the verified static Android surface fallback (`glassEnabled={false}`)
 * rather than native AGSL `BeunLiquidGlassView` until physical device GPU
 * profiling clears REFRACTION_DEVICE_PENDING. This guarantees strict Android
 * layer order (surface -> active lens -> visible icon & label) with zero
 * elevation/LinearLayout occlusion of tab items.
 *
 * TODO(V10.3-W02): Enable glassEnabled={true} after physical device verification
 * on Android 12+ (API 31+) with AGSL RenderNode support. Test for: GPU frame time
 * < 8ms during tab switch, no overdraw artifacts on the active lens, and graceful
 * fallback on API < 31. GlassSurface is already wired into FloatingCapsuleTabBar;
 * flipping this flag is the only change needed once verification clears.
 */
export function BeunTabBar(props: BottomTabBarProps) {
  return <FloatingCapsuleTabBar {...props} glassEnabled={false} />;
}
