import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Text } from './Text';

export interface RadioProps {
  label: string;
  selected: boolean;
  onSelect?: () => void;
  disabled?: boolean;
  testID?: string;
}

export function Radio({
  label,
  selected,
  onSelect,
  disabled = false,
  testID,
}: RadioProps) {
  const { colors } = useTheme();
  const minTarget = getMinTouchTarget();

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={onSelect}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      aria-checked={selected}
      style={({ pressed }) => [
        styles.row,
        { minHeight: minTarget, opacity: pressed && !disabled ? 0.78 : 1 },
      ]}
    >
      <View
        style={[
          styles.outer,
          {
            borderRadius: RADIUS.pill,
            borderColor: disabled
              ? colors.disabled.border
              : selected
                ? colors.accent.primary
                : colors.border.strong,
          },
        ]}
      >
        {selected ? (
          <View
            style={[
              styles.inner,
              {
                borderRadius: RADIUS.pill,
                backgroundColor: disabled ? colors.disabled.text : colors.accent.primary,
              },
            ]}
          />
        ) : null}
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
  },
  outer: {
    width: 24,
    height: 24,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    width: 12,
    height: 12,
  },
  label: {
    flex: 1,
  },
});
