import React from 'react';
import { Platform } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { BeunTabBar as AndroidBeunTabBar } from './BeunTabBar.android';
import { BeunTabBar as IosBeunTabBar } from './BeunTabBar.ios';
import { BeunTabBar as WebBeunTabBar } from './BeunTabBar.web';

export function BeunTabBar(props: BottomTabBarProps) {
  if (Platform.OS === 'ios') {
    return <IosBeunTabBar {...props} />;
  }
  if (Platform.OS === 'android') {
    return <AndroidBeunTabBar {...props} />;
  }
  return <WebBeunTabBar {...props} />;
}
