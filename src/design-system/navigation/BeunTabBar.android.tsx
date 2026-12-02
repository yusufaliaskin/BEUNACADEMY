import React from 'react';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { FloatingCapsuleTabBar } from './FloatingCapsuleTabBar';

/**
 * Android floating capsule tab bar with measured active-tab lens and AGSL refraction adapter.
 */
export function BeunTabBar(props: BottomTabBarProps) {
  return <FloatingCapsuleTabBar {...props} glassEnabled={false} />;
}
