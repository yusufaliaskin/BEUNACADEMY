import React, { useState } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { usePressMotion } from '@/design-system/motion';
import { RADIUS, getMinTouchTarget } from '@/design-system/tokens';
import { Icon, type IconName } from './Icon';

export interface IconButtonProps {
  name: IconName;
  accessibilityLabel: string;
  onPress?: () => void;
  size?: number;
  variant?: 'default' | 'surface' | 'accent';
  disabled?: boolean;
  selected?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function IconButton({
  name,
  accessibilityLabel,
  onPress,
  size = 22,
  variant = 'default',
  disabled = false,
  selected = false,
  testID,
  style,
}: IconButtonProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const minTarget = getMinTouchTarget();
  const press = usePressMotion({ disabled });

  const backgroundColor =
    variant === 'accent'
      ? colors.accent.subtle
      : variant === 'surface'
        ? colors.surface
        : 'transparent';

  const iconColor = disabled
    ? colors.disabled.text
    : selected || variant === 'accent'
      ? colors.accent.primary
      : colors.text.primary;

  return (
    <Animated.View style={[press.animatedStyle, style]}>
      <Pressable
        testID={testID}
        disabled={disabled}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled, selected }}
        hitSlop={4}
        style={[
          styles.base,
          {
            minWidth: minTarget,
            minHeight: minTarget,
            borderRadius: RADIUS.pill,
            backgroundColor,
            borderWidth: focused ? 2 : variant === 'surface' ? 1 : 0,
            borderColor: focused ? colors.focus : colors.border.subtle,
            opacity: disabled ? 0.4 : 1,
          },
        ]}
      >
        <Icon name={name} size={size} color={iconColor} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
