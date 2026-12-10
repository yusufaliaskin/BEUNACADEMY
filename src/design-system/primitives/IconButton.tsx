import React, { createContext, useContext, useState } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { usePressMotion } from '@/design-system/motion';
import { BORDER_WIDTH, RADIUS, getMinTouchTarget } from '@/design-system/tokens';
import { Icon, type IconName } from './Icon';

/**
 * Allows Header action slots to give unspecified IconButtons the same framed
 * circular 'surface' treatment as BackButton so left & right header chrome stay symmetrical.
 */
export const HeaderSlotIconVariantContext = createContext<
  'default' | 'surface' | 'accent' | null
>(null);

export interface IconButtonProps {
  ref?: React.Ref<React.ComponentRef<typeof Pressable>>;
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
  ref: pressableRef,
  name,
  accessibilityLabel,
  onPress,
  size = 22,
  variant,
  disabled = false,
  selected = false,
  testID,
  style,
}: IconButtonProps) {
  const { colors } = useTheme();
  const slotDefaultVariant = useContext(HeaderSlotIconVariantContext);
  const resolvedVariant = variant ?? slotDefaultVariant ?? 'default';
  const [focused, setFocused] = useState(false);
  const minTarget = getMinTouchTarget();
  const press = usePressMotion({ disabled });

  const backgroundColor =
    resolvedVariant === 'accent'
      ? colors.accent.subtle
      : resolvedVariant === 'surface'
        ? colors.surface
        : 'transparent';

  const iconColor = disabled
    ? colors.disabled.text
    : selected || resolvedVariant === 'accent'
      ? colors.accent.primary
      : colors.text.primary;

  return (
    <Animated.View style={[press.animatedStyle, style]}>
      <Pressable
        ref={pressableRef}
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
            width: minTarget,
            height: minTarget,
            minWidth: minTarget,
            minHeight: minTarget,
            borderRadius: RADIUS.pill,
            backgroundColor,
            borderWidth: focused
              ? BORDER_WIDTH.focus
              : resolvedVariant === 'surface'
                ? BORDER_WIDTH.thin
                : 0,
            borderColor: focused ? colors.focus : colors.border.subtle,
            opacity: disabled ? 0.45 : 1,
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
