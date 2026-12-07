import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export interface SafeKeyboardContainerProps {
  children: React.ReactNode;
  keyboardVerticalOffset?: number;
  style?: StyleProp<ViewStyle>;
  /**
   * Android only. MainActivity uses `windowSoftInputMode=adjustResize` (edge-to-edge), so the
   * window already resizes for the IME; adding KeyboardAvoidingView on top double-compensates
   * and causes clipping/jumping. Default 'none' = plain view. Opt in only if adjustResize
   * is unavailable for a surface.
   */
  androidBehavior?: 'none' | 'padding' | 'height';
}

export function resolveKeyboardBehavior(
  os: string,
  androidBehavior: 'none' | 'padding' | 'height' = 'none',
): 'padding' | 'height' | undefined {
  if (os === 'ios') return 'padding';
  if (os === 'android') return androidBehavior === 'none' ? undefined : androidBehavior;
  return undefined;
}

export function SafeKeyboardContainer({
  children,
  keyboardVerticalOffset = 0,
  style,
  androidBehavior = 'none',
}: SafeKeyboardContainerProps) {
  const behavior = resolveKeyboardBehavior(Platform.OS, androidBehavior);

  if (!behavior) {
    return <View style={[styles.flex, style]}>{children}</View>;
  }

  return (
    <KeyboardAvoidingView
      style={[styles.flex, style]}
      behavior={behavior}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});
