import React from 'react';
import { StyleSheet, View } from 'react-native';
import { getNativeGlassView, isNativeGlassAvailable } from './nativeBridge';
import type { BeunLiquidGlassViewProps } from './types';

const NativeGlassView = getNativeGlassView();

interface NativeGlassSurfaceWrapperProps extends BeunLiquidGlassViewProps {
  defaultEnabled: boolean;
}

/**
 * Shared native/fallback surface wrapper for iOS and Android.
 * Resolves the native view class once at module load time (React Compiler safe).
 */
export function NativeGlassSurfaceWrapper({
  defaultEnabled,
  enabled = defaultEnabled,
  lensRect,
  cornerRadius = 24,
  tintColor = 'rgba(255,255,255,0.72)',
  edgeColor = 'rgba(0,174,199,0.22)',
  intensity = 0.75,
  theme = 'light',
  reduceTransparency = false,
  fallbackColor = '#FFFFFF',
  forceFallback = false,
  style,
  testID,
  accessibilityLabel,
  children,
}: NativeGlassSurfaceWrapperProps) {
  const canUseNative =
    enabled &&
    !forceFallback &&
    !reduceTransparency &&
    isNativeGlassAvailable() &&
    NativeGlassView !== null;

  if (canUseNative && NativeGlassView) {
    return (
      <NativeGlassView
        enabled={enabled}
        lensRect={lensRect}
        cornerRadius={cornerRadius}
        tintColor={tintColor}
        edgeColor={edgeColor}
        intensity={Math.max(0, Math.min(1, intensity))}
        theme={theme}
        reduceTransparency={reduceTransparency}
        fallbackColor={fallbackColor}
        forceFallback={forceFallback}
        accessibilityLabel={accessibilityLabel}
        testID={testID ?? 'beun-liquid-glass-native'}
        style={[{ borderRadius: cornerRadius, overflow: 'hidden' }, style]}
      >
        {children}
      </NativeGlassView>
    );
  }

  return (
    <View
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.container,
        {
          borderRadius: cornerRadius,
          backgroundColor: fallbackColor,
          borderColor: edgeColor,
        },
        style,
      ]}
    >
      <View
        testID="beun-liquid-glass-fallback"
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.fallbackLayer,
          {
            borderRadius: cornerRadius,
            backgroundColor: fallbackColor,
          },
        ]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    borderWidth: 1,
  },
  fallbackLayer: {
    zIndex: 0,
    elevation: 0,
  },
});
