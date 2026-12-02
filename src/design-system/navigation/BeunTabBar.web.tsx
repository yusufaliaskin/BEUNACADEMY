import React from 'react';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { FloatingCapsuleTabBar } from './FloatingCapsuleTabBar';

/**
 * Web layout preview tab bar (opaque/translucent layout preview only; never native glass).
 */
export function BeunTabBar(props: BottomTabBarProps) {
  return <FloatingCapsuleTabBar {...props} glassEnabled={false} />;
}
