import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { BrandLogo } from '@/design-system/primitives';
import { Z_INDEX } from '@/design-system/tokens';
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

export interface BrandIntroProps {
  /** Notifies the root layout as soon as the dark brand overlay starts dismissing. */
  readonly onDismiss?: () => void;
}

/**
 * Logo-only brand intro that continues the native splash on exactly the same
 * background and logo size. It never waits for catalog data: it fades as soon as
 * the auth gate has resolved (or after a short bounded fallback).
 */
export function BrandIntro({ onDismiss }: BrandIntroProps = {}) {
  const [visible, setVisible] = useState(!hasShownThisProcess);
  const [blocking, setBlocking] = useState(!hasShownThisProcess);
  const { reduceMotion } = useMotionConfig();
  const { status } = useAuthGate();
  const services = useOptionalAppServices();
  const overlayOpacity = useSharedValue(1);
  const logoScale = useSharedValue(1);
  const fadeStartedRef = useRef(false);
  const mountedAtRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resumeFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const authReady = status !== 'loading' || Boolean(services?.publicCatalog);

  const onDismissRef = useRef(onDismiss);
  const dismissedNotifiedRef = useRef(false);

  useEffect(() => {
    mountedAtRef.current ??= Date.now();
  }, []);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const notifyDismiss = useCallback(() => {
    if (dismissedNotifiedRef.current) return;
    dismissedNotifiedRef.current = true;
    onDismissRef.current?.();
  }, []);

  const clearPendingTimers = useCallback(() => {
    if (unmountTimerRef.current) {
      clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    if (resumeFallbackTimerRef.current) {
      clearTimeout(resumeFallbackTimerRef.current);
      resumeFallbackTimerRef.current = null;
    }
  }, []);

  const dismissImmediately = useCallback(() => {
    fadeStartedRef.current = true;
    clearPendingTimers();
    setBlocking(false);
    setVisible(false);
    notifyDismiss();
  }, [clearPendingTimers, notifyDismiss]);

  const fadeOut = useCallback(() => {
    if (fadeStartedRef.current) return;
    fadeStartedRef.current = true;
    setBlocking(false);
    notifyDismiss();
    const unmountSoon = (delay: number) => {
      if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = setTimeout(() => {
        unmountTimerRef.current = null;
        setVisible(false);
      }, delay);
    };
    if (reduceMotion) {
      overlayOpacity.set(
        withTiming(0, { duration: 120 }, (finished) => {
          if (finished) runOnJS(setVisible)(false);
        }),
      );
      unmountSoon(260);
      return;
    }
    // A very slight settle on the logo, then a controlled cross-fade.
    logoScale.set(withTiming(1.03, { duration: 420 }));
    overlayOpacity.set(
      withDelay(
        240,
        withTiming(0, { duration: 240 }, (finished) => {
          if (finished) runOnJS(setVisible)(false);
        }),
      ),
    );
    unmountSoon(760);
  }, [logoScale, notifyDismiss, overlayOpacity, reduceMotion]);

  useEffect(() => {
    if (!visible) {
      notifyDismiss();
      return;
    }
    hasShownThisProcess = true;
  }, [notifyDismiss, visible]);

  useEffect(() => () => clearPendingTimers(), [clearPendingTimers]);

  // Last-resort unmount: an interrupted Reanimated animation (backgrounding,
  // process pause, native driver hiccup) must never leave the navy layer on top
  // of the authenticated app.
  useEffect(() => {
    if (!visible) return;
    const hardStop = setTimeout(() => {
      dismissImmediately();
    }, MAX_VISIBLE_MS + 700);
    return () => clearTimeout(hardStop);
  }, [dismissImmediately, visible]);

  useEffect(() => {
    if (!visible) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const mountedAt = mountedAtRef.current ?? Date.now();
      const elapsed = Date.now() - mountedAt;
      if (fadeStartedRef.current || elapsed >= MAX_VISIBLE_MS) {
        dismissImmediately();
        return;
      }
      if (authReady) {
        fadeOut();
        return;
      }
      // JS timers pause in the background; re-arm a wall-clock-accurate fallback
      // so an unresolved auth restore still dismisses on time after resume.
      if (resumeFallbackTimerRef.current) clearTimeout(resumeFallbackTimerRef.current);
      const remaining = Math.max(0, MAX_VISIBLE_MS - elapsed);
      resumeFallbackTimerRef.current = setTimeout(() => {
        resumeFallbackTimerRef.current = null;
        fadeOut();
      }, remaining);
    });
    return () => subscription.remove();
  }, [authReady, dismissImmediately, fadeOut, visible]);

  useEffect(() => {
    if (!visible) return;

    if (authReady) {
      const timer = setTimeout(fadeOut, reduceMotion ? 120 : MIN_VISIBLE_MS);
      return () => clearTimeout(timer);
    }

    // Bounded fallback: an unresolved session or offline restore must never trap
    // the user on the intro.
    const mountedAt = mountedAtRef.current ?? Date.now();
    const elapsed = Date.now() - mountedAt;
    const remaining = Math.max(0, MAX_VISIBLE_MS - elapsed);
    const fallback = setTimeout(fadeOut, remaining);
    return () => clearTimeout(fallback);
  }, [visible, authReady, reduceMotion, fadeOut]);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlayOpacity.value }));
  const logoStyle = useAnimatedStyle(() => ({ transform: [{ scale: logoScale.value }] }));

  if (!visible) return null;

  return (
    <Animated.View
      style={[styles.overlay, overlayStyle]}
      pointerEvents={blocking ? 'auto' : 'none'}
      accessibilityLabel="BEUN Academy açılıyor"
      testID="brand-intro"
    >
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
    zIndex: Z_INDEX.toast,
  },
  logoStage: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
