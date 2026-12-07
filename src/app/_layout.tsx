import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { BrandIntro } from '@/components/BrandIntro';
import { RootProviders } from '@/providers/RootProviders';
import { useTheme } from '@/providers/ThemeProvider';
import { AuthSceneLayout } from '@/providers/AuthSceneBoundary';
import { PushNotificationBridge } from '@/providers/PushNotificationBridge';
import { useMotionConfig } from '@/design-system/motion/useMotionConfig';

try {
  void SplashScreen.preventAutoHideAsync().catch(() => undefined);
} catch {
  // Ignore in non-native or test environments
}

function ThemedRootStack() {
  const { resolvedMode, isThemeReady, colors } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const [introActive, setIntroActive] = useState(true);
  const hasHiddenSplashRef = useRef(false);

  const hideNativeSplashOnce = useCallback(() => {
    if (hasHiddenSplashRef.current) return;
    hasHiddenSplashRef.current = true;
    try {
      void SplashScreen.hideAsync().catch(() => undefined);
    } catch {
      // Ignore in non-native or test environments
    }
  }, []);

  // Own SplashScreen.hideAsync() in one deterministic place: hide as soon as
  // theme bootstrapping resolves, with a bounded watchdog so a stalled boot
  // never leaves the native splash stuck.
  useEffect(() => {
    if (isThemeReady) {
      hideNativeSplashOnce();
      return undefined;
    }
    const watchdog = setTimeout(() => {
      hideNativeSplashOnce();
    }, 3000);
    return () => clearTimeout(watchdog);
  }, [hideNativeSplashOnce, isThemeReady]);

  const handleIntroDismiss = useCallback(() => {
    setIntroActive(false);
  }, []);

  return (
    <>
      <StatusBar style={introActive || resolvedMode === 'dark' ? 'light' : 'dark'} />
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
      <BrandIntro onDismiss={handleIntroDismiss} />
      <PushNotificationBridge />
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
