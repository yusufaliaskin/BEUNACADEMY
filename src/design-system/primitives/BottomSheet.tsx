/* eslint-disable react-hooks/immutability, react-hooks/refs -- Reanimated shared values and runOnJS callbacks are touched from gesture/effect callbacks by design. */
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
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
import { SPRING_PRESETS } from '@/design-system/motion/springs';
import { ELEVATION, MOTION_DURATION, RADIUS, SPACING } from '@/design-system/tokens';
import { IconButton } from './IconButton';
import { Text } from './Text';

export interface BottomSheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  testID?: string;
}

const OPEN_RISE = 48;
const CLOSE_DISTANCE = 240;
const DISMISS_DISTANCE = 80;
const DISMISS_VELOCITY = 900;

/**
 * Gesture-driven sheet: the backdrop fades with the drag, the sheet tracks the
 * finger, release below the threshold springs back, and an exit animation always
 * finishes before the sheet unmounts. The drag handle (not the body) captures the
 * pan so inner scrolling never fights the dismiss gesture.
 */
export function BottomSheet({ visible, title, onClose, children, testID }: BottomSheetProps) {
  const { colors, reduceMotion } = useTheme();
  const { height, isShortLandscape, isMediumOrLarger, dialogMaxWidth } = useWindowSizeClass();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const maxSheetHeight = Math.max(220, Math.round(height * (isShortLandscape ? 0.9 : 0.85)));

  const [mounted, setMounted] = useState(visible);
  const closingRef = useRef(false);
  const translateY = useSharedValue(visible ? 0 : OPEN_RISE);
  const fade = useSharedValue(visible ? 1 : 0);
  const sheetHeight = useSharedValue(CLOSE_DISTANCE * 3);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const finishClose = useCallback(() => {
    // A reopen during the exit animation cancels this callback; never unmount the new sheet.
    if (!closingRef.current) return;
    closingRef.current = false;
    translateY.value = OPEN_RISE;
    setMounted(false);
  }, [translateY]);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (reduceMotion) {
      fade.value = 0;
      translateY.value = OPEN_RISE;
      onCloseRef.current();
      finishClose();
      return;
    }
    fade.value = withTiming(0, {
      duration: MOTION_DURATION.press.max,
      easing: Easing.in(Easing.quad),
    });
    translateY.value = withTiming(sheetHeight.value, {
      duration: MOTION_DURATION.select.max,
      easing: Easing.in(Easing.cubic),
    }, (finished) => {
      if (finished) runOnJS(finishClose)();
    });
    onCloseRef.current();
  }, [fade, finishClose, reduceMotion, sheetHeight, translateY]);

  useEffect(() => {
    if (visible) {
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
        duration: MOTION_DURATION.select.max,
        easing: Easing.out(Easing.quad),
      });
      translateY.value = withSpring(0, SPRING_PRESETS.gentle);
    } else if (mounted) {
      requestClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduceMotion]);

  useEffect(() => {
    if (!visible || typeof document === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [requestClose, visible]);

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
      translateY.value = withSpring(0, SPRING_PRESETS.gentle);
    });

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: fade.value * interpolate(translateY.value, [0, CLOSE_DISTANCE], [1, 0], 'clamp'),
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  if (!mounted) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={requestClose}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, backdropStyle]}
        />
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={requestClose}
          accessibilityLabel={TR_STRINGS.common.close}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
          style={styles.keyboardWrap}
        >
        <Animated.View
          testID={testID}
          accessibilityViewIsModal
          onLayout={(event) => {
            const measured = event.nativeEvent.layout.height;
            if (measured > 0) sheetHeight.value = measured;
          }}
          style={[
            styles.sheet,
            ELEVATION.elevated,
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
                <Text variant="sectionTitle" style={styles.title}>
                  {title}
                </Text>
                <IconButton
                  name="close"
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
    borderTopWidth: 1,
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
