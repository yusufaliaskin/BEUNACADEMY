import React from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS } from '@/design-system/tokens';
import {
  BeunLiquidGlassView,
  type LiquidGlassLensRect,
} from '../../../modules/beun-liquid-glass/src';

export type GlassSurfaceVariant = 'capsule' | 'card' | 'bar';

export interface GlassSurfaceProps {
  enabled?: boolean;
  variant?: GlassSurfaceVariant;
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

const DEFAULT_RADIUS_BY_VARIANT: Record<GlassSurfaceVariant, number> = {
  capsule: RADIUS.sheet,
  card: RADIUS.card,
  bar: RADIUS.row,
};

/**
 * Design-system Liquid Glass adapter wrapping BeunLiquidGlassView.
 * Delivers controlled Apple-style translucency with a subtle top specular highlight rim,
 * crisp Light/Dark contrast, and clean opaque fallback when reduceTransparency,
 * highContrast, or flat glass mode is active.
 */
export function GlassSurface({
  enabled = Platform.OS === 'ios',
  variant = 'capsule',
  lensRect,
  cornerRadius,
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
  const resolvedIntensity =
    effectiveReduceTransparency || forceFallback
      ? 0
      : liquidGlassMode === 'full'
        ? intensity
        : liquidGlassMode === 'reduced'
          ? Math.min(0.38, intensity)
          : 0;
  const resolvedRadius = cornerRadius ?? DEFAULT_RADIUS_BY_VARIANT[variant];
  const showSpecularHighlight = !effectiveReduceTransparency && !forceFallback && !highContrast && liquidGlassMode !== 'flat';

  return (
    <BeunLiquidGlassView
      enabled={enabled}
      lensRect={lensRect}
      cornerRadius={resolvedRadius}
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
      {showSpecularHighlight ? (
        <View
          pointerEvents="none"
          style={[
            styles.specularRim,
            {
              borderRadius: resolvedRadius,
              borderTopColor: colors.glass.highlight,
            },
          ]}
        />
      ) : null}
      {children}
    </BeunLiquidGlassView>
  );
}

const styles = StyleSheet.create({
  specularRim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 0,
    elevation: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
  },
});
