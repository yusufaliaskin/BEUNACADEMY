/**
 * Web-only bridge stub for BeunLiquidGlass.
 * Avoids importing native Expo module managers in Expo Web bundles.
 */
export function isNativeGlassAvailable(): boolean {
  return false;
}

export function getNativeGlassView(): null {
  return null;
}
