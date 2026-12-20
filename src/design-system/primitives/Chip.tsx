import React, { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export interface ChipProps {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  leadingIcon?: IconName;
  onPress?: () => void;
  testID?: string;
}

export function Chip({
  label,
  selected = false,
  disabled = false,
  leadingIcon,
  onPress,
  testID,
}: ChipProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const minTarget = getMinTouchTarget();

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: minTarget,
          minWidth: minTarget,
          borderRadius: RADIUS.pill,
          backgroundColor: disabled
            ? colors.disabled.background
            : selected
              ? colors.accent.subtle
              : colors.surface,
          borderWidth: focused && !disabled ? 2 : 1,
          borderColor: focused && !disabled
            ? colors.focus
            : disabled
            ? colors.disabled.border
            : selected
              ? colors.accent.primary
              : colors.border.subtle,
          opacity: pressed && !disabled ? 0.8 : 1,
        },
      ]}
    >
      {leadingIcon ? (
        <Icon
          name={leadingIcon}
          size={16}
          color={disabled ? colors.disabled.text : selected ? colors.accent.primary : colors.text.secondary}
        />
      ) : null}
      <Text
        variant="label"
        tone={disabled ? 'muted' : selected ? 'accent' : 'primary'}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderWidth: 1,
  },
});
