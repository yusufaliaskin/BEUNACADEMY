import React from 'react';
import { NativeGlassSurfaceWrapper } from './NativeGlassSurfaceWrapper';
import type { BeunLiquidGlassViewProps } from './types';

export function BeunLiquidGlassView(props: BeunLiquidGlassViewProps) {
  return <NativeGlassSurfaceWrapper {...props} defaultEnabled />;
}
