import type React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

export interface LiquidGlassLensRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cornerRadius?: number;
}

export type LiquidGlassTheme = 'light' | 'dark';

export interface BeunLiquidGlassViewProps {
  /**
   * Enables native glass/refraction rendering when hardware and accessibility gates allow it.
   * Defaults to false on Android until physical device profiling clears REFRACTION_DEVICE_PENDING.
   */
  enabled?: boolean;
  /**
   * Optional inner lens rectangle (in view-local dp/pt) for sliding capsule refraction.
   */
  lensRect?: LiquidGlassLensRect;
  /**
   * Outer capsule corner radius (dp/pt).
   */
  cornerRadius?: number;
  /**
   * Adaptive tint color over refracted background.
   */
  tintColor?: string;
  /**
   * Edge specular / border stroke color.
   */
  edgeColor?: string;
  /**
   * Refraction intensity in [0, 1].
   */
  intensity?: number;
  /**
   * Light or dark luminance adaptation mode.
   */
  theme?: LiquidGlassTheme;
  /**
   * Forces accessible opaque fallback when user or app enables reduceTransparency.
   */
  reduceTransparency?: boolean;
  /**
   * Opaque fallback background color when native glass is disabled or unavailable.
   */
  fallbackColor?: string;
  /**
   * Developer toggle (e.g., GlassLab) to simulate API < 33 / GPU fallback.
   */
  forceFallback?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
  children?: React.ReactNode;
}
