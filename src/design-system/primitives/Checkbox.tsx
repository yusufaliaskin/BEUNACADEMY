import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Icon } from './Icon';
import { Text } from './Text';
import { getFocusRingStyle, useFocusRing } from './focusRing';

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange?: (next: boolean) => void;
  disabled?: boolean;
  /**
   * Layout-only override (margins, flex). The visual structure — box, ring, label —
   * stays owned by the primitive so screens never fork it.
   */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled = false,
  style,
  testID,
}: CheckboxProps) {
  const { colors } = useTheme();
  const minTarget = getMinTouchTarget();
  const { focused, focusRingProps } = useFocusRing();

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={() => onChange?.(!checked)}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      aria-checked={checked}
      {...focusRingProps}
      style={({ pressed }) => [
        styles.row,
        { minHeight: minTarget, opacity: pressed && !disabled ? 0.78 : 1 },
        style,
        getFocusRingStyle(colors.focus, focused),
      ]}
    >
      <View
        style={[
          styles.box,
          {
            borderRadius: RADIUS.xs + 2,
            backgroundColor: checked
              ? disabled
                ? colors.disabled.background
                : colors.accent.primary
              : 'transparent',
            borderColor: disabled
              ? colors.disabled.border
              : checked
                ? colors.accent.primary
                : colors.border.strong,
          },
        ]}
      >
        {checked ? <Icon name="checkmark" size={16} color={colors.accent.onPrimary} /> : null}
      </View>
      <Text variant="body" tone={disabled ? 'muted' : 'primary'} style={styles.label}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.xs + 2,
    // The focus ring reuses this border slot, so focusing never changes the row geometry.
    borderWidth: BORDER_WIDTH.focus,
    borderColor: 'transparent',
  },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flex: 1,
  },
});
