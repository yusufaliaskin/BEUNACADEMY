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
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  leadingIcon?: IconName;
  trailingIcon?: IconName;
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
  trailingIcon,
  accessibilityLabel,
  accessibilityHint,
  testID,
  style,
}: ButtonProps) {
  const { colors, hapticsEnabled } = useTheme();
  const [focused, setFocused] = useState(false);
  const isDisabled = disabled || loading;
  const minTarget = getMinTouchTarget();
  const height =
    size === 'lg'
      ? 52
      : size === 'md'
        ? Math.max(44, minTarget)
        : 40;
  const horizontalPadding =
    size === 'lg' ? SPACING.xl : size === 'md' ? SPACING.lg : SPACING.md;
  const verticalPadding =
    size === 'lg' ? SPACING.md : size === 'md' ? SPACING.sm : SPACING.xs;
  const iconSize = size === 'sm' ? 16 : 18;
  const press = usePressMotion({ disabled: isDisabled });

  const bgByVariant: Record<ButtonVariant, string> = {
    primary: colors.primaryAction.background,
    secondary: colors.surface,
    ghost: 'transparent',
    danger: colors.danger,
  };

  const textTone = variant === 'primary' || variant === 'danger' ? 'onPrimary' : 'primary';
  const foregroundColor = isDisabled
    ? colors.disabled.text
    : variant === 'primary'
      ? colors.primaryAction.foreground
      : variant === 'danger'
        ? colors.accent.onPrimary
        : variant === 'secondary'
          ? colors.accent.secondary
          : colors.text.primary;
  const spinnerColor =
    variant === 'primary'
      ? colors.primaryAction.foreground
      : variant === 'danger'
        ? colors.accent.onPrimary
        : colors.accent.primary;

  return (
    <Animated.View
      style={[fullWidth ? styles.fullWidth : undefined, press.animatedStyle, style]}
    >
      <Pressable
        testID={testID}
        disabled={isDisabled}
        onPress={() => {
          if (hapticsEnabled) {
            void import('@/services/device/deviceCapabilities')
              .then((m) => m.triggerLightHaptic())
              .catch(() => undefined);
          }
          onPress?.();
        }}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        hitSlop={size === 'sm' ? 4 : undefined}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        style={[
          styles.base,
          {
            minHeight: height,
            minWidth: minTarget,
            paddingHorizontal: horizontalPadding,
            paddingVertical: verticalPadding,
            borderRadius: RADIUS.control,
            backgroundColor: isDisabled ? colors.disabled.background : bgByVariant[variant],
            borderColor: focused
              ? colors.focus
              : isDisabled
                ? colors.disabled.border
                : variant === 'secondary'
                  ? colors.accent.secondary
                  : 'transparent',
            borderWidth: focused
              ? BORDER_WIDTH.focus
              : variant === 'secondary' || isDisabled
                ? BORDER_WIDTH.thin
                : 0,
          },
        ]}
      >
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator size="small" color={spinnerColor} />
          ) : leadingIcon ? (
            <Icon name={leadingIcon} size={iconSize} color={foregroundColor} />
          ) : null}
          <Text
            variant={size === 'sm' ? 'label' : 'button'}
            tone={isDisabled ? 'muted' : textTone}
            style={{ color: foregroundColor }}
          >
            {label}
          </Text>
          {!loading && trailingIcon ? (
            <Icon name={trailingIcon} size={iconSize} color={foregroundColor} />
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignSelf: 'stretch',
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
