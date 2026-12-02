import { Platform } from 'react-native';
import { BeunLiquidGlassView as AndroidView } from './BeunLiquidGlassView.android';
import { BeunLiquidGlassView as IosView } from './BeunLiquidGlassView.ios';
import { BeunLiquidGlassView as WebView } from './BeunLiquidGlassView.web';
import type { BeunLiquidGlassViewProps } from './types';

export function BeunLiquidGlassView(props: BeunLiquidGlassViewProps) {
  if (Platform.OS === 'ios') {
    return IosView(props);
  }
  if (Platform.OS === 'android') {
    return AndroidView(props);
  }
  return WebView(props);
}
