import { Platform } from 'react-native';
import { requireOptionalNativeModule, requireNativeViewManager } from 'expo-modules-core';
import type React from 'react';
import type { BeunLiquidGlassViewProps } from './types';

interface BeunLiquidGlassNativeModule {
  isNativeGlassAvailable?: () => boolean;
}

let cachedNativeModule: BeunLiquidGlassNativeModule | null | undefined;
let cachedNativeView: React.ComponentType<BeunLiquidGlassViewProps> | null | undefined;

function getNativeModule(): BeunLiquidGlassNativeModule | null {
  if (cachedNativeModule !== undefined) {
    return cachedNativeModule;
  }
  if (Platform.OS === 'web') {
    cachedNativeModule = null;
    return null;
  }
  try {
    cachedNativeModule = requireOptionalNativeModule<BeunLiquidGlassNativeModule>('BeunLiquidGlass');
  } catch {
    cachedNativeModule = null;
  }
  return cachedNativeModule;
}

/**
 * Returns true only when the native BeunLiquidGlass Expo Module is linked AND
 * the host OS/GPU supports hardware glass (iOS 26+ UIGlassEffect or Android API 33+ AGSL RuntimeShader).
 */
export function isNativeGlassAvailable(): boolean {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    const mod = getNativeModule();
    if (!mod || typeof mod.isNativeGlassAvailable !== 'function') {
      return false;
    }
    return Boolean(mod.isNativeGlassAvailable());
  } catch {
    return false;
  }
}

export function getNativeGlassView(): React.ComponentType<BeunLiquidGlassViewProps> | null {
  if (Platform.OS === 'web' || !isNativeGlassAvailable()) {
    return null;
  }
  if (cachedNativeView !== undefined) {
    return cachedNativeView;
  }
  try {
    cachedNativeView = requireNativeViewManager<BeunLiquidGlassViewProps>('BeunLiquidGlass');
  } catch {
    cachedNativeView = null;
  }
  return cachedNativeView;
}
