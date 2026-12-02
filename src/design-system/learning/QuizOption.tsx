import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Icon } from '@/design-system/primitives/Icon';
import { Text } from '@/design-system/primitives/Text';

export type QuizOptionMode = 'single' | 'multiple';
export type QuizOptionState = 'default' | 'correct' | 'incorrect';

export interface QuizOptionProps {
  label: string;
  mode?: QuizOptionMode;
  selected: boolean;
  state?: QuizOptionState;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function QuizOption({
  label,
  mode = 'single',
  selected,
  state = 'default',
  disabled = false,
  onPress,
  testID,
}: QuizOptionProps) {
  const { colors } = useTheme();
  const minTarget = getMinTouchTarget();

  const borderColor =
    state === 'correct'
      ? colors.success
      : state === 'incorrect'
        ? colors.danger
        : selected
          ? colors.accent.primary
          : colors.border.subtle;

  const backgroundColor =
    state === 'correct'
      ? colors.successSubtle
      : state === 'incorrect'
        ? colors.dangerSubtle
        : selected
          ? colors.accent.subtle
          : colors.surface;

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole={mode === 'single' ? 'radio' : 'checkbox'}
      accessibilityLabel={label}
      accessibilityState={
        mode === 'single'
          ? { selected, disabled }
          : { checked: selected, disabled }
      }
      style={({ pressed }) => [
        styles.row,
        {
          minHeight: Math.max(52, minTarget),
          borderRadius: RADIUS.row,
          borderColor,
          backgroundColor,
          borderWidth: selected || state !== 'default' ? 2 : 1,
          opacity: pressed && !disabled ? 0.85 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.indicator,
          {
            borderRadius: mode === 'single' ? RADIUS.pill : RADIUS.xs + 2,
            borderColor: state === 'correct' ? colors.success : state === 'incorrect' ? colors.danger : selected ? colors.accent.primary : colors.border.strong,
            backgroundColor: selected
              ? state === 'correct'
                ? colors.success
                : state === 'incorrect'
                  ? colors.danger
                  : colors.accent.primary
              : 'transparent',
          },
        ]}
      >
        {selected ? (
          <Icon
            name={state === 'incorrect' ? 'close' : 'checkmark'}
            size={14}
            color={colors.accent.onPrimary}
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
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    gap: SPACING.md,
  },
  indicator: {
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
