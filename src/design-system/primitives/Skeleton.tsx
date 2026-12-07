import React, { useEffect, useId, useState } from 'react';
import { AppState, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  makeMutable,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '@/providers/ThemeProvider';
import { useMotionConfig } from '@/design-system/motion';
import { BORDER_WIDTH, RADIUS } from '@/design-system/tokens';

export interface SkeletonProps {
  width?: DimensionValue;
  height: number;
  radius?: number;
  animated?: boolean;
  /** Screens pass focus state so covered screens do not keep a shimmer alive. */
  active?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

// One shared driver keeps every visible skeleton in phase and avoids per-element timers.
function createShimmerValue(): SharedValue<number> {
  if (typeof makeMutable === 'function') return makeMutable(0);
  // Minimal stand-in for environments with a partial Reanimated mock (never used on device).
  const fallback = { value: 0, get: () => fallback.value, set: (next: unknown) => { if (typeof next === 'number') fallback.value = next; } };
  return fallback as unknown as SharedValue<number>;
}

// UI-thread, time-based (frame-rate independent) 0..1..0 pulse.
const shimmer = createShimmerValue();
const SHIMMER_HALF_CYCLE_MS = 750;
let subscribers = 0;
let loop = false;

function publishDriverState() {
  if (process.env.NODE_ENV === 'production' || typeof globalThis === 'undefined') return;
  (globalThis as typeof globalThis & { __BEUN_SKELETON_DRIVER__?: { subscribers: number; running: boolean } }).__BEUN_SKELETON_DRIVER__ = {
    subscribers,
    running: Boolean(loop),
  };
}

function startLoop() {
  if (loop) return;
  loop = true;
  cancelAnimation(shimmer);
  shimmer.set(0);
  shimmer.set(
    withRepeat(
      withTiming(1, { duration: SHIMMER_HALF_CYCLE_MS, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    ),
  );
  publishDriverState();
}

function stopLoop() {
  if (!loop) return;
  loop = false;
  cancelAnimation(shimmer);
  shimmer.set(0);
  publishDriverState();
}

function subscribeShimmer() {
  subscribers += 1;
  startLoop();
  publishDriverState();
  return () => {
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0) stopLoop();
    publishDriverState();
  };
}

let appStateSubscription: { remove: () => void } | null = null;
function ensureAppStateSubscription() {
  if (appStateSubscription) return;
  appStateSubscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      if (subscribers > 0) startLoop();
    } else {
      stopLoop();
    }
  });
}

function useAppActive() {
  const [active, setActive] = useState(() => AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  useEffect(() => {
    ensureAppStateSubscription();
    const subscription = AppState.addEventListener('change', (state) => {
      setActive(state === 'active');
    });
    return () => subscription.remove();
  }, []);
  return active;
}

/**
 * Shared Skeleton Glass surface: stable geometry, a soft vertical gradient and a
 * single synchronized pulse. One driver serves every instance; it stops when the
 * app is backgrounded, the screen is not focused, or Reduce Motion is enabled.
 */
export function Skeleton({
  width = '100%',
  height,
  radius = RADIUS.md,
  animated = true,
  active = true,
  style,
  testID,
}: SkeletonProps) {
  const { colors } = useTheme();
  const { reduceMotion } = useMotionConfig({ active });
  const appActive = useAppActive();
  const gradientId = useId();
  const shouldAnimate = Boolean(animated && active && appActive && !reduceMotion);
  const isShimmerActive = shouldAnimate && process.env.NODE_ENV !== 'test';

  useEffect(() => {
    if (!isShimmerActive) return undefined;
    ensureAppStateSubscription();
    return subscribeShimmer();
  }, [isShimmerActive]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: interpolate(shimmer.value, [0, 1], [0.12, 0.5]),
  }));

  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      accessibilityState={{ busy: shouldAnimate }}
      style={[
        styles.surface,
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.border.subtle,
        },
        style,
      ]}
    >
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0.35" y2="1">
            <Stop offset="0" stopColor={colors.surfaceElevated} stopOpacity="0.9" />
            <Stop offset="0.55" stopColor={colors.surfaceMuted} stopOpacity="0.55" />
            <Stop offset="1" stopColor={colors.surfaceElevated} stopOpacity="0.75" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
      </Svg>
      {isShimmerActive ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.pulse, { backgroundColor: colors.surfaceElevated }, pulseStyle]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    borderWidth: BORDER_WIDTH.thin,
    overflow: 'hidden',
  },
  pulse: {
    borderRadius: RADIUS.pill,
  },
});
