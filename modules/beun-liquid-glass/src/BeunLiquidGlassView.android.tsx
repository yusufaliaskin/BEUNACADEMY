import React from 'react';
import { NativeGlassSurfaceWrapper } from './NativeGlassSurfaceWrapper';
import type { BeunLiquidGlassViewProps } from './types';

/**
 * Android API 33+ AGSL RuntimeShader + RenderEffect + RenderNode refraction adapter.
 * Defaults enabled to false unless explicitly opted in (e.g., GlassLab) until physical device
 * profiling clears REFRACTION_DEVICE_PENDING.
 */
export function BeunLiquidGlassView(props: BeunLiquidGlassViewProps) {
  return <NativeGlassSurfaceWrapper {...props} defaultEnabled={false} />;
}
