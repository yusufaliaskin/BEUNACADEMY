import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { usePressMotion } from '@/design-system/motion';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'lg';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  leadingIcon?: IconName;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  disabled = false,
  loading = false,
  fullWidth = false,
  leadingIcon,
  accessibilityLabel,
  accessibilityHint,
  testID,
  style,
}: ButtonProps) {
  const { colors, hapticsEnabled } = useTheme();
  const [focused, setFocused] = useState(false);
  const isDisabled = disabled || loading;
  const minTarget = getMinTouchTarget();
  const height = size === 'lg' ? 52 : Math.max(44, minTarget);
  const press = usePressMotion({ disabled: isDisabled });

  const bgByVariant: Record<ButtonVariant, string> = {
    primary: colors.accent.fill,
    secondary: colors.surface,
    ghost: 'transparent',
    danger: colors.danger,
  };

  const textTone = variant === 'primary' || variant === 'danger' ? 'onPrimary' : 'primary';
  const spinnerColor =
    variant === 'primary' ? colors.accent.onFill : variant === 'danger' ? colors.accent.onPrimary : colors.accent.primary;

  return (
    <Animated.View
      style={[fullWidth ? styles.fullWidth : undefined, press.animatedStyle, style]}
    >
      <Pressable
        testID={testID}
        disabled={isDisabled}
        onPress={() => { if (hapticsEnabled) { void import('@/services/device/deviceCapabilities').then((m) => m.triggerLightHaptic()).catch(() => undefined); } onPress?.(); }}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        style={[
          styles.base,
          {
            minHeight: height,
            minWidth: minTarget,
            borderRadius: RADIUS.control,
            backgroundColor: isDisabled ? colors.disabled.background : bgByVariant[variant],
            borderColor: focused
              ? colors.focus
              : variant === 'secondary'
                ? colors.accent.secondary
                : 'transparent',
            borderWidth: focused ? 2 : variant === 'secondary' ? 1 : 0,
          },
        ]}
      >
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator size="small" color={spinnerColor} />
          ) : leadingIcon ? (
            <Icon
              name={leadingIcon}
              size={18}
              color={isDisabled ? colors.disabled.text : variant === 'primary' ? colors.accent.onFill : variant === 'danger' ? colors.accent.onPrimary : variant === 'secondary' ? colors.accent.secondary : colors.text.primary}
            />
          ) : null}
          <Text
            variant="label"
            tone={isDisabled ? 'muted' : textTone}
            style={
              isDisabled
                ? { color: colors.disabled.text }
                : variant === 'primary'
                  ? { color: colors.accent.onFill }
                  : variant === 'danger'
                    ? { color: colors.accent.onPrimary }
                    : variant === 'secondary'
                      ? { color: colors.accent.secondary }
                      : undefined
            }
          >
            {label}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignSelf: 'stretch',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullWidth: {
    width: '100%',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
});
