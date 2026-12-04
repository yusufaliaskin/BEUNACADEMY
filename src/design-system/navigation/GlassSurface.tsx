import React from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS } from '@/design-system/tokens';
import {
  BeunLiquidGlassView,
  type LiquidGlassLensRect,
} from '../../../modules/beun-liquid-glass/src';

export interface GlassSurfaceProps {
  enabled?: boolean;
  lensRect?: LiquidGlassLensRect;
  cornerRadius?: number;
  intensity?: number;
  tintColor?: string;
  edgeColor?: string;
  fallbackColor?: string;
  forceFallback?: boolean;
  reduceTransparencyOverride?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
  children?: React.ReactNode;
}

/**
 * Design-system glass adapter wrapping BeunLiquidGlassView.
 * Automatically honors ThemeProvider's reduceTransparency, highContrast, and light/dark tokens.
 */
export function GlassSurface({
  enabled = Platform.OS === 'ios',
  lensRect,
  cornerRadius = RADIUS.sheet,
  intensity = 0.78,
  tintColor,
  edgeColor,
  fallbackColor,
  forceFallback = false,
  reduceTransparencyOverride,
  style,
  testID,
  accessibilityLabel,
  children,
}: GlassSurfaceProps) {
  const { colors, resolvedMode, reduceTransparency, highContrast, liquidGlassMode } = useTheme();
  const effectiveReduceTransparency =
    reduceTransparencyOverride ?? (reduceTransparency || highContrast || liquidGlassMode === 'flat');
  const resolvedIntensity = liquidGlassMode === 'full' ? intensity : liquidGlassMode === 'reduced' ? 0.35 : 0;

  return (
    <BeunLiquidGlassView
      enabled={enabled}
      lensRect={lensRect}
      cornerRadius={cornerRadius}
      intensity={resolvedIntensity}
      theme={resolvedMode}
      tintColor={tintColor ?? colors.glass.tint}
      edgeColor={edgeColor ?? colors.glass.edge}
      fallbackColor={fallbackColor ?? colors.glass.fallback}
      reduceTransparency={effectiveReduceTransparency}
      forceFallback={forceFallback}
      style={style}
      testID={testID}
      accessibilityLabel={accessibilityLabel}
    >
      {children}
    </BeunLiquidGlassView>
  );
}
