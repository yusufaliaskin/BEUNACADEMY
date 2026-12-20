import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { usePressMotion } from '@/design-system/motion';
import {
  BORDER_WIDTH,
  LAYOUT_SPACING,
  RADIUS,
  getElevationStyle,
} from '@/design-system/tokens';
import { getFocusRingStyle, useFocusRing } from './focusRing';

export interface CardProps {
  children: React.ReactNode;
  onPress?: () => void;
  elevated?: boolean;
  padded?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function Card({
  children,
  onPress,
  elevated = false,
  padded = true,
  accessibilityLabel,
  testID,
  style,
}: CardProps) {
  const { colors, resolvedMode } = useTheme();
  const press = usePressMotion({ disabled: !onPress, pressedScale: 0.985, pressedOpacity: 0.94 });
  const { focused, focusRingProps } = useFocusRing();

  const baseStyle: ViewStyle = {
    backgroundColor: elevated ? colors.surfaceElevated : colors.surface,
    borderColor: colors.border.subtle,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.card,
    padding: padded ? LAYOUT_SPACING.cardPadding : 0,
    ...getElevationStyle(elevated ? 'card' : 'none', resolvedMode),
  };

  if (!onPress) {
    return (
      <View testID={testID} style={[baseStyle, style]}>
        {children}
      </View>
    );
  }

  return (
    <Animated.View style={press.animatedStyle}>
      <Pressable
        testID={testID}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        {...focusRingProps}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={[baseStyle, styles.pressable, style, getFocusRingStyle(colors.focus, focused)]}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pressable: {
    overflow: 'hidden',
  },
});
