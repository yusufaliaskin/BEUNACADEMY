import React, { useState } from 'react';
import {
  Platform,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { translateText, useLanguage } from '@/localization/languageStore';
import { MAX_FONT_SIZE_MULTIPLIER, RADIUS, SPACING, TYPOGRAPHY_SCALE } from '@/design-system/tokens';
import { Text } from './Text';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label?: string;
  helperText?: string;
  error?: string | null;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  inputWrapperStyle?: StyleProp<ViewStyle>;
}

export function TextField({
  label,
  helperText,
  error,
  leading,
  trailing,
  editable = true,
  containerStyle,
  inputWrapperStyle,
  onFocus,
  onBlur,
  placeholder,
  accessibilityLabel,
  ...rest
}: TextFieldProps) {
  const { colors, fontScale } = useTheme();
  const language = useLanguage();
  const [focused, setFocused] = useState(false);

  const hasError = Boolean(error);
  const borderColor = hasError
    ? colors.danger
    : focused
      ? colors.focus
      : colors.border.subtle;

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
            borderRadius: RADIUS.control,
            backgroundColor: editable ? colors.surface : colors.disabled.background,
            borderColor,
            borderWidth: focused || hasError ? 2 : 1,
          },
          inputWrapperStyle,
        ]}
      >
        {leading ? <View style={styles.adornment}>{leading}</View> : null}
        <TextInput
          editable={editable}
          maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
          placeholderTextColor={colors.text.muted}
          accessibilityLabel={translateText(accessibilityLabel ?? label ?? '', language) || undefined}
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
        {trailing ? <View style={styles.adornment}>{trailing}</View> : null}
      </View>
      {hasError ? (
        <Text variant="caption" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : helperText ? (
        <Text variant="caption" tone="secondary">
          {helperText}
        </Text>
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
    paddingHorizontal: SPACING.md,
    gap: SPACING.sm,
  },
  input: {
    flex: 1,
    paddingVertical: SPACING.sm,
  },
  adornment: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
