import type { BottomTabBarProps } from 'expo-router/tabs';

/**
 * iOS uses Expo Router's platform-native `NativeTabs` (`UITabBar` + iOS 26+ Liquid Glass)
 * directly in `(tabs)/_layout.tsx`. Returning null here guarantees a duplicate JS tab bar
 * is never rendered on iOS.
 */
export function BeunTabBar(_props: BottomTabBarProps): null {
  return null;
}
