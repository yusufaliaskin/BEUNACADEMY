import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { BeunLiquidGlassViewProps } from './types';

/**
 * Web layout preview surface only. Never reports native glass availability.
 */
export function BeunLiquidGlassView({
  enabled = false,
  cornerRadius = 24,
  tintColor = 'rgba(255,255,255,0.82)',
  edgeColor = 'rgba(0,174,199,0.22)',
  reduceTransparency = false,
  fallbackColor = '#FFFFFF',
  forceFallback = false,
  style,
  testID,
  accessibilityLabel,
  children,
}: BeunLiquidGlassViewProps) {
  const useOpaque = !enabled || forceFallback || reduceTransparency;
  const surfaceColor = useOpaque ? fallbackColor : tintColor;

  return (
    <View
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.container,
        {
          borderRadius: cornerRadius,
          backgroundColor: surfaceColor,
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
          {
            borderRadius: cornerRadius,
            backgroundColor: surfaceColor,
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
});
