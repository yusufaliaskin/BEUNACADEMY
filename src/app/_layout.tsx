import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { BrandIntro } from '@/components/BrandIntro';
import { RootProviders } from '@/providers/RootProviders';
import { useTheme } from '@/providers/ThemeProvider';
import { AuthSceneLayout } from '@/providers/AuthSceneBoundary';
import { useMotionConfig } from '@/design-system/motion/useMotionConfig';

try {
  void SplashScreen.preventAutoHideAsync();
} catch {
  // Ignore in non-native or test environments
}

function ThemedRootStack() {
  const { resolvedMode, isThemeReady, colors } = useTheme();
  const { reduceMotion } = useMotionConfig();

  useEffect(() => {
    if (isThemeReady) {
      try {
        void SplashScreen.hideAsync();
      } catch {
        // Ignore in non-native or test environments
      }
    }
  }, [isThemeReady]);

  return (
    <>
      <StatusBar style={resolvedMode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenLayout={({ route, children }) => (
          <AuthSceneLayout route={route}>
            {children}
          </AuthSceneLayout>
        )}
        screenOptions={{
          headerShown: false,
          animation: reduceMotion
            ? 'none'
            : Platform.select({ ios: 'default', android: 'slide_from_right', default: 'fade' }),
          contentStyle: { backgroundColor: colors.canvas },
        }}
      />
      <BrandIntro />
    </>
  );
}

export default function RootLayout() {
  return (
    <RootProviders restoreSession>
      <ThemedRootStack />
    </RootProviders>
  );
}
