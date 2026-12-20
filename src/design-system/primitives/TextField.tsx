import React, { useId, useState } from 'react';
import {
  Platform,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextInputInstance,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { translateText, useLanguage } from '@/localization/languageStore';
import {
  BORDER_WIDTH,
  MAX_FONT_SIZE_MULTIPLIER,
  RADIUS,
  SPACING,
  TYPOGRAPHY_SCALE,
  getMinTouchTarget,
} from '@/design-system/tokens';
import { Text } from './Text';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  inputRef?: React.Ref<TextInputInstance>;
  label?: string;
  helperText?: string;
  error?: string | null;
  /**
   * Reserves vertical height for the helper/error caption line so validation
   * messages appear without jumping surrounding form buttons.
   */
  reserveMessageSpace?: boolean;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  inputWrapperStyle?: StyleProp<ViewStyle>;
}

export function TextField({
  inputRef,
  label,
  helperText,
  error,
  reserveMessageSpace = false,
  leading,
  trailing,
  editable = true,
  containerStyle,
  inputWrapperStyle,
  onFocus,
  onBlur,
  placeholder,
  accessibilityLabel,
  accessibilityHint,
  ...rest
}: TextFieldProps) {
  const { colors, fontScale } = useTheme();
  const language = useLanguage();
  const [focused, setFocused] = useState(false);
  const messageId = useId();
  const minTouchTarget = Math.max(44, getMinTouchTarget());

  const hasError = Boolean(error);
  const emphasizedBorder = focused || hasError;
  const borderWidth = emphasizedBorder ? BORDER_WIDTH.focus : BORDER_WIDTH.thin;
  const borderCompensation = emphasizedBorder ? 1 : 0;
  const borderColor = focused
    ? colors.focus
    : hasError
      ? colors.danger
      : colors.border.subtle;
  const showMessageSlot = hasError || Boolean(helperText) || reserveMessageSpace;

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? (
        <Text variant="label" tone={hasError ? 'danger' : 'primary'}>
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputWrapper,
          {
            minHeight: 52,
            borderRadius: RADIUS.input,
            backgroundColor: editable ? colors.surface : colors.disabled.background,
            borderColor,
            borderWidth,
            paddingLeft: SPACING.md - borderCompensation,
            paddingRight: (trailing ? SPACING.xs : SPACING.md) - borderCompensation,
          },
          inputWrapperStyle,
        ]}
      >
        {leading ? <View style={styles.adornment}>{leading}</View> : null}
        <TextInput
          ref={inputRef}
          editable={editable}
          focusable={editable}
          maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
          placeholderTextColor={colors.text.muted}
          accessibilityLabel={
            translateText(accessibilityLabel ?? label ?? placeholder ?? '', language) || undefined
          }
          accessibilityHint={error ? [accessibilityHint, error].filter(Boolean).join('. ') : accessibilityHint ?? helperText}
          {...(Platform.OS === 'web'
            ? {
                // A non-editable field is display-only: keep it out of the keyboard tab order
                // so consumers wrapping it in a Pressable expose a single clean focus stop.
                tabIndex: editable ? undefined : -1,
              }
            : {})}
          {...(Platform.OS === 'web' && (error || helperText)
            ? { 'aria-describedby': messageId, 'aria-invalid': hasError }
            : {})}
          accessibilityState={{ disabled: !editable }}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            styles.input,
            {
              minHeight: minTouchTarget,
              fontSize: TYPOGRAPHY_SCALE.body.fontSize * fontScale,
              color: editable ? colors.text.primary : colors.disabled.text,
            },
            Platform.OS === 'web'
              ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
              : null,
          ]}
          {...rest}
          placeholder={placeholder ? translateText(placeholder, language) : undefined}
        />
        {trailing ? <View style={styles.trailingAdornment}>{trailing}</View> : null}
      </View>
      {showMessageSlot ? (
        <View style={styles.messageSlot}>
          {hasError ? (
            <Text nativeID={messageId} variant="caption" tone="danger" accessibilityRole="alert">
              {error}
            </Text>
          ) : helperText ? (
            <Text nativeID={messageId} variant="caption" tone="secondary">
              {helperText}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.xs,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: SPACING.sm,
  },
  adornment: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  trailingAdornment: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  messageSlot: {
    minHeight: 18,
    justifyContent: 'center',
  },
});
