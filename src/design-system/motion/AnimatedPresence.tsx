import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { MOTION_DURATION } from '@/design-system/tokens';
import { createTimingConfig, getReducedMotionDuration, type MotionFamily } from './springs';
import { useMotionConfig } from './useMotionConfig';

/**
 * Safety ceiling added to the exit duration so a lost animation callback can never
 * leave an invisible surface mounted. Derived from the shortest motion family.
 */
const EXIT_FALLBACK_BUFFER_MS = MOTION_DURATION.press.max;

export interface AnimatedPresenceProps {
  visible: boolean;
  children: React.ReactNode;
  family?: MotionFamily;
  slideOffset?: number;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Calm, interruptible presence wrapper.
 * Mounting stays synchronous, but unmounting waits for the exit animation to finish so a
 * dismissal is never cut off (`rendered` gate + timing callback, `BottomSheet` pattern).
 * Collapses slide/travel under reduceMotion and pauses animations when offscreen (active=false).
 */
export function AnimatedPresence({
  visible,
  children,
  family = 'select',
  slideOffset = 8,
  active = true,
  style,
  testID,
}: AnimatedPresenceProps) {
  const { reduceMotion, shouldPauseOffscreen } = useMotionConfig({ active });
  const opacity = useSharedValue(visible ? 1 : 0);
  const translateY = useSharedValue(visible ? 0 : slideOffset);

  const [rendered, setRenderedState] = useState<boolean>(visible);
  const renderedRef = useRef(visible);
  const exitFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setRendered = useCallback((next: boolean) => {
    if (renderedRef.current === next) return;
    renderedRef.current = next;
    setRenderedState(next);
  }, []);

  const finishExit = useCallback(() => {
    if (exitFallbackRef.current) {
      clearTimeout(exitFallbackRef.current);
      exitFallbackRef.current = null;
    }
    setRendered(false);
  }, [setRendered]);

  useEffect(() => {
    if (exitFallbackRef.current) {
      clearTimeout(exitFallbackRef.current);
      exitFallbackRef.current = null;
    }

    cancelAnimation(opacity);
    cancelAnimation(translateY);

    if (visible) {
      // Keep the subtree alive while visible so a hide can animate out from here.
      setRendered(true);
    }

    if (shouldPauseOffscreen) {
      // Paused/offscreen: freeze the current frame without forcing a mount or unmount decision.
      return;
    }

    if (visible) {
      if (reduceMotion) {
        opacity.value = withTiming(1, { duration: getReducedMotionDuration(family) });
        translateY.value = 0;
        return;
      }

      const timing = createTimingConfig(family);
      opacity.value = withTiming(1, timing);
      translateY.value = withTiming(0, timing);
      return;
    }

    if (!renderedRef.current) {
      return;
    }

    const exitDuration = reduceMotion
      ? getReducedMotionDuration(family)
      : MOTION_DURATION[family].default;
    const exitTiming = reduceMotion ? { duration: exitDuration } : createTimingConfig(family);

    // Reduce Motion keeps a very short fade and never travels.
    translateY.value = reduceMotion ? 0 : withTiming(slideOffset, exitTiming);
    opacity.value = withTiming(0, exitTiming, (finished) => {
      'worklet';
      if (finished) {
        runOnJS(finishExit)();
      }
    });

    exitFallbackRef.current = setTimeout(finishExit, exitDuration + EXIT_FALLBACK_BUFFER_MS);
  }, [
    visible,
    family,
    slideOffset,
    reduceMotion,
    shouldPauseOffscreen,
    opacity,
    translateY,
    setRendered,
    finishExit,
  ]);

  useEffect(() => {
    return () => {
      if (exitFallbackRef.current) {
        clearTimeout(exitFallbackRef.current);
        exitFallbackRef.current = null;
      }
      cancelAnimation(opacity);
      cancelAnimation(translateY);
    };
  }, [opacity, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  if (!visible && !rendered) {
    return null;
  }

  return (
    <Animated.View
      testID={testID}
      // A closing surface must not swallow touches during its exit animation.
      pointerEvents={visible ? 'auto' : 'none'}
      style={[animatedStyle, style]}
    >
      {children}
    </Animated.View>
  );
}
