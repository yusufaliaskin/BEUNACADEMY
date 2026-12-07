import React from 'react';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { FloatingCapsuleTabBar } from './FloatingCapsuleTabBar';
import { useTheme } from '@/providers/ThemeProvider';
import { isNativeGlassAvailable } from '../../../modules/beun-liquid-glass/src';

/**
 * Android floating capsule tab bar with measured active-tab lens and AGSL refraction adapter.
 */
export function BeunTabBar(props: BottomTabBarProps) {
  const { liquidGlassMode } = useTheme();
  // Native AGSL refraction stays opt-in (REFRACTION_DEVICE_PENDING): only 'full' mode enables it.
  // 'flat' and 'reduced' use the lightweight JS fallback (no extra overdraw layers).
  const glassEnabled = liquidGlassMode === 'full' && isNativeGlassAvailable();
  return <FloatingCapsuleTabBar {...props} glassEnabled={glassEnabled} />;
}
