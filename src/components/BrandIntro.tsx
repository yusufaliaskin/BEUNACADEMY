import React, { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { BrandLogo } from '@/design-system/primitives';
import { useMotionConfig } from '@/design-system/motion/useMotionConfig';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';

let hasShownThisProcess = false;

/** Must match the native splash background so there is never a white frame. */
const SPLASH_BACKGROUND = '#0B1530';
/** Matches the native splash `imageWidth` (160dp) for a seamless hand-off. */
const LOGO_SIZE = 160;
const MIN_VISIBLE_MS = 450;
const MAX_VISIBLE_MS = 2500;

/**
 * Logo-only brand intro that continues the native splash on exactly the same
 * background and logo size. It never waits for catalog data: it fades as soon as
 * the auth gate has resolved (or after a short bounded fallback).
 */
export function BrandIntro() {
  const [visible, setVisible] = useState(!hasShownThisProcess);
  const [blocking, setBlocking] = useState(true);
  const { reduceMotion } = useMotionConfig();
  const { status } = useAuthGate();
  const services = useOptionalAppServices();
  const overlayOpacity = useSharedValue(1);
  const logoScale = useSharedValue(1);
  const fadeStartedRef = useRef(false);

  const authReady = status !== 'loading' || Boolean(services?.publicCatalog);

  useEffect(() => {
    if (!visible) return;
    hasShownThisProcess = true;
    try {
      void SplashScreen.hideAsync();
    } catch {
      // Non-native environments (web/tests) have no native splash.
    }
  }, [visible]);

  // Last-resort unmount: an interrupted Reanimated animation (backgrounding,
  // process pause, native driver hiccup) must never leave the navy layer on top
  // of the authenticated app.
  useEffect(() => {
    if (!visible) return;
    const hardStop = setTimeout(() => {
      setBlocking(false);
      setVisible(false);
    }, MAX_VISIBLE_MS + 700);
    return () => clearTimeout(hardStop);
  }, [visible]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && fadeStartedRef.current) {
        setBlocking(false);
        setVisible(false);
      }
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const unmountSoon = (delay: number) => {
      setTimeout(() => setVisible(false), delay);
    };
    const fadeOut = () => {
      if (fadeStartedRef.current) return;
      fadeStartedRef.current = true;
      setBlocking(false);
      if (reduceMotion) {
        overlayOpacity.value = withTiming(0, { duration: 120 }, (finished) => {
          if (finished) runOnJS(setVisible)(false);
        });
        unmountSoon(260);
        return;
      }
      // A very slight settle on the logo, then a controlled cross-fade.
      logoScale.value = withTiming(1.03, { duration: 420 });
      overlayOpacity.value = withDelay(
        240,
        withTiming(0, { duration: 240 }, (finished) => {
          if (finished) runOnJS(setVisible)(false);
        }),
      );
      unmountSoon(760);
    };

    if (authReady) {
      const timer = setTimeout(fadeOut, reduceMotion ? 120 : MIN_VISIBLE_MS);
      return () => clearTimeout(timer);
    }

    // Bounded fallback: an unresolved session or offline restore must never trap
    // the user on the intro.
    const fallback = setTimeout(fadeOut, MAX_VISIBLE_MS);
    return () => clearTimeout(fallback);
  }, [visible, authReady, reduceMotion, overlayOpacity, logoScale]);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlayOpacity.value }));
  const logoStyle = useAnimatedStyle(() => ({ transform: [{ scale: logoScale.value }] }));

  if (!visible) return null;

  return (
    <Animated.View
      style={[styles.overlay, overlayStyle]}
      pointerEvents={blocking ? 'auto' : 'none'}
      accessibilityLabel="BEÜN Academy açılıyor"
      testID="brand-intro"
    >
      <StatusBar style="light" />
      <View style={styles.logoStage}>
        <Animated.View style={logoStyle}>
          <BrandLogo size={LOGO_SIZE} testID="brand-intro-logo" />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: SPLASH_BACKGROUND,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    zIndex: 1000,
    elevation: 1000,
  },
  logoStage: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
