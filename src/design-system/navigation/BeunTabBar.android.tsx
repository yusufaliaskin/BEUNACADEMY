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
 */
export function BeunTabBar(props: BottomTabBarProps) {
  return <FloatingCapsuleTabBar {...props} glassEnabled={false} />;
}
