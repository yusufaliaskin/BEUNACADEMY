import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import {
  SPRING_PRESETS,
  createTimingConfig,
  useMotionConfig,
} from '@/design-system/motion';
import {
  BORDER_WIDTH,
  MOTION_DURATION,
  RADIUS,
  SPACING,
  getElevationStyle,
} from '@/design-system/tokens';
import { Button, Icon, Text } from '@/design-system/primitives';
import { authenticateWithBiometrics, hasBiometrics } from '@/services/device/deviceCapabilities';
import {
  readAppLockSettings,
  subscribeAppLockSettings,
  writeAppLockSettings,
  type AppLockSettings,
} from '@/services/device/appLockStorage';

const EXIT_FALLBACK_BUFFER_MS = MOTION_DURATION.micro.max;
const UNLOCK_FOCUS_GRACE_MS = 1500;
const INITIAL_CARD_OFFSET = 12;
const INITIAL_CARD_SCALE = 0.96;

export function AppLockProvider({ children }: { children: React.ReactNode }) {
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { dialogMaxWidth, height, isShortLandscape } = useWindowSizeClass();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const [settings, setSettings] = useState<AppLockSettings | null>(null);
  const [locked, setLocked] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [authFailed, setAuthFailed] = useState(false);

  const settingsRef = useRef<AppLockSettings | null>(null);
  const unlockingRef = useRef(false);
  const lastUnlockedAtRef = useRef(0);
  const renderedRef = useRef(false);
  const exitFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLocked = Boolean(settings?.enabled && locked);

  const backdropOpacity = useSharedValue(isLocked ? 1 : 0);
  const cardOpacity = useSharedValue(isLocked ? 1 : 0);
  const cardScale = useSharedValue(isLocked ? 1 : INITIAL_CARD_SCALE);
  const cardTranslateY = useSharedValue(isLocked ? 0 : INITIAL_CARD_OFFSET);

  const clearExitTimer = useCallback(() => {
    if (exitFallbackRef.current) {
      clearTimeout(exitFallbackRef.current);
      exitFallbackRef.current = null;
    }
  }, []);

  const finishExit = useCallback(() => {
    clearExitTimer();
    if (!renderedRef.current) return;
    renderedRef.current = false;
    setRendered(false);
  }, [clearExitTimer]);

  useEffect(() => {
    let active = true;
    void readAppLockSettings().then((value) => {
      if (!active) return;
      settingsRef.current = value;
      setSettings(value);
      if (value.enabled && hasBiometrics()) {
        setLocked(true);
      }
    });
    const unsubscribe = subscribeAppLockSettings((value) => {
      if (!active) return;
      settingsRef.current = value;
      setSettings(value);
      if (!value.enabled) {
        setLocked(false);
        setAuthFailed(false);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const current = settingsRef.current;
      if (!current?.enabled || !hasBiometrics()) return;
      // Ignore transient inactive/active transitions fired by the OS biometric prompt itself.
      if (unlockingRef.current) return;
      if (state === 'background' || state === 'inactive') {
        const next = { ...current, lastActiveAt: Date.now() };
        settingsRef.current = next;
        void writeAppLockSettings({ lastActiveAt: next.lastActiveAt });
        return;
      }
      if (state === 'active') {
        if (Date.now() - lastUnlockedAtRef.current < UNLOCK_FOCUS_GRACE_MS) return;
        const last = current.lastActiveAt ?? 0;
        if (Date.now() - last >= current.timeoutSeconds * 1000) {
          setAuthFailed(false);
          setLocked(true);
        }
      }
    });
    return () => subscription.remove();
  }, []);

  // Block Android hardware Back button while locked so the overlay cannot be bypassed.
  useEffect(() => {
    if (!isLocked || Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener?.('hardwareBackPress', () => true);
    return () => subscription?.remove?.();
  }, [isLocked]);

  useEffect(() => {
    clearExitTimer();
    cancelAnimation(backdropOpacity);
    cancelAnimation(cardOpacity);
    cancelAnimation(cardScale);
    cancelAnimation(cardTranslateY);

    if (isLocked) {
      const wasRendered = renderedRef.current;
      renderedRef.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronous mount gate protects hidden content immediately.
      setRendered(true);

      if (reduceMotion) {
        backdropOpacity.value = 1;
        cardOpacity.value = 1;
        cardScale.value = 1;
        cardTranslateY.value = 0;
        return;
      }

      if (!wasRendered) {
        cardScale.value = INITIAL_CARD_SCALE;
        cardTranslateY.value = INITIAL_CARD_OFFSET;
      }
      const enterTiming = createTimingConfig('standard');
      backdropOpacity.value = withTiming(1, enterTiming);
      cardOpacity.value = withTiming(1, enterTiming);
      cardScale.value = withSpring(1, SPRING_PRESETS.sheet);
      cardTranslateY.value = withSpring(0, SPRING_PRESETS.sheet);
      return;
    }

    if (!renderedRef.current) return;

    if (reduceMotion) {
      backdropOpacity.value = 0;
      cardOpacity.value = 0;
      finishExit();
      return;
    }

    const exitDuration = MOTION_DURATION.standard.default;
    const exitTiming = createTimingConfig('standard');

    cardTranslateY.value = withTiming(INITIAL_CARD_OFFSET, exitTiming);
    cardOpacity.value = withTiming(0, exitTiming);
    backdropOpacity.value = withTiming(0, exitTiming, (finished) => {
      'worklet';
      if (finished) {
        runOnJS(finishExit)();
      }
    });
    exitFallbackRef.current = setTimeout(finishExit, exitDuration + EXIT_FALLBACK_BUFFER_MS);
  }, [
    backdropOpacity,
    cardOpacity,
    cardScale,
    cardTranslateY,
    clearExitTimer,
    finishExit,
    isLocked,
    reduceMotion,
  ]);

  useEffect(() => {
    return () => {
      clearExitTimer();
      cancelAnimation(backdropOpacity);
      cancelAnimation(cardOpacity);
      cancelAnimation(cardScale);
      cancelAnimation(cardTranslateY);
    };
  }, [backdropOpacity, cardOpacity, cardScale, cardTranslateY, clearExitTimer]);

  const unlock = useCallback(async () => {
    if (unlockingRef.current) return;
    unlockingRef.current = true;
    setUnlocking(true);
    setAuthFailed(false);
    try {
      const ok = await authenticateWithBiometrics('BEUN Academy kilidini aç');
      if (!ok) {
        setAuthFailed(true);
        return;
      }
      const now = Date.now();
      lastUnlockedAtRef.current = now;
      setLocked(false);
      const next = {
        ...(settingsRef.current ?? { enabled: true, timeoutSeconds: 60, lastActiveAt: null }),
        lastActiveAt: now,
      };
      settingsRef.current = next;
      void writeAppLockSettings({ lastActiveAt: now });
    } finally {
      unlockingRef.current = false;
      setUnlocking(false);
    }
  }, []);

  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  const cardAnimatedStyle = useAnimatedStyle(() => ({
    opacity: cardOpacity.value,
    transform: [
      { translateY: cardTranslateY.value },
      { scale: cardScale.value },
    ],
  }));

  const maxDialogHeight = Math.max(
    240,
    height - Math.max(insets.top + insets.bottom, SPACING.xxxl * 2),
  );
  const horizPad = isShortLandscape ? SPACING.md : SPACING.xl;
  const vertPad = isShortLandscape ? SPACING.md : SPACING.xl;

  return (
    <>
      {children}
      {rendered ? (
        <Modal
          visible
          transparent
          animationType="none"
          statusBarTranslucent
          onRequestClose={() => {}}
        >
          <View
            pointerEvents={isLocked ? 'auto' : 'none'}
            style={[
              styles.backdrop,
              {
                paddingTop: Math.max(insets.top, vertPad),
                paddingBottom: Math.max(insets.bottom, vertPad),
                paddingLeft: Math.max(insets.left, horizPad),
                paddingRight: Math.max(insets.right, horizPad),
              },
            ]}
          >
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: colors.scrim },
                backdropAnimatedStyle,
              ]}
            />
            <Animated.View
              accessibilityViewIsModal
              testID="app-lock-overlay"
              style={[
                styles.dialog,
                getElevationStyle('elevated', resolvedMode),
                {
                  maxWidth: dialogMaxWidth,
                  maxHeight: maxDialogHeight,
                  backgroundColor: colors.surfaceElevated,
                  borderColor: colors.border.subtle,
                  borderRadius: RADIUS.dialog,
                },
                cardAnimatedStyle,
              ]}
            >
              <ScrollView bounces={false} contentContainerStyle={styles.card}>
                <View style={[styles.iconBadge, { backgroundColor: colors.brand.soft }]}>
                  <Icon name="lock-closed-outline" size={24} color={colors.brand.primary} />
                </View>
                <Text variant="sectionTitle" align="center">
                  Uygulama Kilitli
                </Text>
                <Text variant="body" tone="secondary" align="center">
                  Devam etmek için cihaz doğrulaması gerekir.
                </Text>
                {authFailed ? (
                  <Text
                    variant="caption"
                    tone="danger"
                    align="center"
                    accessibilityRole="alert"
                    testID="app-lock-error"
                  >
                    Doğrulama Başarısız
                  </Text>
                ) : null}
                <Button
                  label="Kilidi Aç"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={unlocking}
                  disabled={unlocking}
                  testID="app-lock-unlock-button"
                  onPress={() => void unlock()}
                />
                <Text variant="caption" tone="muted" align="center">
                  Biyometrik doğrulama başarısız olursa cihaz parolası kullanılabilir.
                </Text>
              </ScrollView>
            </Animated.View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialog: {
    width: '100%',
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.xl,
  },
  card: {
    gap: SPACING.md,
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.pill,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
