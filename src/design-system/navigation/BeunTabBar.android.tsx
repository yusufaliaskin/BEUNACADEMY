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
  const glassEnabled = liquidGlassMode !== 'flat' && isNativeGlassAvailable();
  return <FloatingCapsuleTabBar {...props} glassEnabled={glassEnabled} />;
}
