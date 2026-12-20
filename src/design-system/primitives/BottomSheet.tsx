/* eslint-disable react-hooks/immutability, react-hooks/refs -- Reanimated shared values and runOnJS callbacks are touched from gesture/effect callbacks by design. */
import React, { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { SPRING_PRESETS, useMotionConfig } from '@/design-system/motion';
import {
  BORDER_WIDTH,
  MOTION_DURATION,
  RADIUS,
  SPACING,
  getElevationStyle,
} from '@/design-system/tokens';
import { IconButton } from './IconButton';
import { Text } from './Text';
import { useModalReturnFocus } from './useModalReturnFocus';

export interface BottomSheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  testID?: string;
  onReturnFocus?: () => boolean;
}

const OPEN_RISE = 48;
const CLOSE_DISTANCE = 240;
const DISMISS_DISTANCE = 80;
const DISMISS_VELOCITY = 900;
const EXIT_FALLBACK_BUFFER_MS = MOTION_DURATION.micro.max;

/**
 * Gesture-driven sheet: the backdrop fades with the drag, the sheet tracks the
 * finger, release below the threshold springs back, and an exit animation always
 * finishes before the sheet unmounts. The drag handle (not the body) captures the
 * pan so inner scrolling never fights the dismiss gesture.
 */
export function BottomSheet({ visible, title, onClose, children, testID, onReturnFocus }: BottomSheetProps) {
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { height, isShortLandscape, isMediumOrLarger, dialogMaxWidth } = useWindowSizeClass();
  const [mounted, setMounted] = useState(visible);
  const restoreFocus = useModalReturnFocus(visible, onReturnFocus);
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const maxSheetHeight = Math.max(220, Math.round(height * (isShortLandscape ? 0.9 : 0.85)));

  const closingRef = useRef(false);
  const closeFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const translateY = useSharedValue(visible ? 0 : OPEN_RISE);
  const fade = useSharedValue(visible ? 1 : 0);
  const sheetHeight = useSharedValue(CLOSE_DISTANCE * 3);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    if (!mounted) restoreFocus();
  }, [mounted, restoreFocus]);

  const clearCloseTimer = useCallback(() => {
    if (closeFallbackTimerRef.current) {
      clearTimeout(closeFallbackTimerRef.current);
      closeFallbackTimerRef.current = null;
    }
  }, []);

  const finishClose = useCallback(() => {
    clearCloseTimer();
    // A reopen during the exit animation cancels this callback; never unmount the new sheet.
    if (!closingRef.current) return;
    closingRef.current = false;
    translateY.value = OPEN_RISE;
    setMounted(false);
  }, [clearCloseTimer, translateY]);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    clearCloseTimer();
    if (reduceMotion) {
      fade.value = 0;
      translateY.value = OPEN_RISE;
      onCloseRef.current();
      finishClose();
      return;
    }
    const exitDuration = MOTION_DURATION.standard.default;
    fade.value = withTiming(0, {
      duration: MOTION_DURATION.micro.max,
      easing: Easing.in(Easing.quad),
    });
    translateY.value = withTiming(sheetHeight.value, {
      duration: exitDuration,
      easing: Easing.in(Easing.cubic),
    }, (finished) => {
      if (finished) runOnJS(finishClose)();
    });
    closeFallbackTimerRef.current = setTimeout(finishClose, exitDuration + EXIT_FALLBACK_BUFFER_MS);
    onCloseRef.current();
  }, [clearCloseTimer, fade, finishClose, reduceMotion, sheetHeight, translateY]);

  useEffect(() => {
    if (visible) {
      clearCloseTimer();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mount gate for the exit animation.
      setMounted(true);
      cancelAnimation(fade);
      cancelAnimation(translateY);
      closingRef.current = false;
      if (reduceMotion) {
        fade.value = 1;
        translateY.value = 0;
        return;
      }
      fade.value = withTiming(1, {
        duration: MOTION_DURATION.standard.default,
        easing: Easing.out(Easing.quad),
      });
      translateY.value = withSpring(0, SPRING_PRESETS.sheet);
    } else if (mounted) {
      requestClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduceMotion]);

  useEffect(() => {
    return () => {
      clearCloseTimer();
      cancelAnimation(fade);
      cancelAnimation(translateY);
    };
  }, [clearCloseTimer, fade, translateY]);

  const panGesture = Gesture.Pan()
    .enabled(!reduceMotion)
    .onUpdate((event) => {
      translateY.value = Math.max(0, event.translationY);
    })
    .onEnd((event) => {
      if (event.translationY > DISMISS_DISTANCE || event.velocityY > DISMISS_VELOCITY) {
        runOnJS(requestClose)();
        return;
      }
      translateY.value = withSpring(0, SPRING_PRESETS.sheet);
    });


  const backdropStyle = useAnimatedStyle(() => ({
    opacity: fade.value * interpolate(translateY.value, [0, CLOSE_DISTANCE], [1, 0], 'clamp'),
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  if (!mounted) return null;

  return (
    <Modal visible transparent accessibilityLabel={title} animationType="none" onRequestClose={requestClose}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, backdropStyle]}
        />
        {Platform.OS === 'web' ? (
          <View
            testID={testID ? `${testID}-backdrop` : undefined}
            style={StyleSheet.absoluteFill}
            accessibilityElementsHidden
            {...{ onClick: requestClose, 'aria-hidden': true }}
          />
        ) : (
          <Pressable
            testID={testID ? `${testID}-backdrop` : undefined}
            style={StyleSheet.absoluteFill}
            onPress={requestClose}
            accessible={false}
            focusable={false}
          />
        )}
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          pointerEvents="box-none"
          style={styles.keyboardWrap}
        >
        <Animated.View
          testID={testID}
          accessibilityViewIsModal
          {...(Platform.OS === 'web' ? { role: 'dialog' as const, 'aria-modal': true, accessibilityLabel: title } : {})}
          onLayout={(event) => {
            const measured = event.nativeEvent.layout.height;
            if (measured > 0) sheetHeight.value = measured;
          }}
          style={[
            styles.sheet,
            getElevationStyle('elevated', resolvedMode),
            {
              maxHeight: maxSheetHeight,
              maxWidth: isMediumOrLarger ? dialogMaxWidth : undefined,
              alignSelf: isMediumOrLarger ? 'center' : 'stretch',
              width: '100%',
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.border.subtle,
              borderTopLeftRadius: RADIUS.sheet,
              borderTopRightRadius: RADIUS.sheet,
              paddingBottom: Math.max(insets.bottom, isShortLandscape ? SPACING.md : SPACING.xl),
            },
            sheetStyle,
          ]}
        >
          <GestureDetector gesture={panGesture}>
            <View style={styles.dragArea}>
              <View style={[styles.handle, { backgroundColor: colors.border.strong }]} />
              <View style={styles.header}>
                <Text variant="sectionTitle" accessibilityRole="header" style={styles.title}>
                  {title}
                </Text>
                <IconButton
                  name="close"
                  size={20}
                  variant="surface"
                  accessibilityLabel={TR_STRINGS.common.close}
                  onPress={requestClose}
                />
              </View>
            </View>
          </GestureDetector>
          <ScrollView
            testID={testID ? `${testID}-scroll` : 'bottom-sheet-scroll'}
            bounces={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.body}
          >
            {children}
          </ScrollView>
        </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  keyboardWrap: { width: '100%', alignItems: 'center' },
  sheet: {
    paddingTop: SPACING.sm,
    paddingHorizontal: SPACING.xl,
    borderTopWidth: BORDER_WIDTH.thin,
    gap: SPACING.md,
  },
  dragArea: {
    gap: SPACING.md,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: RADIUS.pill,
    marginBottom: SPACING.xs,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  title: {
    flex: 1,
  },
  body: {
    gap: SPACING.md,
  },
});
