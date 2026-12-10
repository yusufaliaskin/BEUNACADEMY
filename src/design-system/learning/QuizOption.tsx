import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { usePressMotion } from '@/design-system/motion';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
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
  const press = usePressMotion({ disabled, pressedScale: 0.985, pressedOpacity: 0.9 });
  const emphasizedBorder = selected || state !== 'default';
  const borderWidth = emphasizedBorder ? BORDER_WIDTH.focus : BORDER_WIDTH.thin;
  const compensation = emphasizedBorder ? 1 : 0;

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
    <Animated.View style={press.animatedStyle}>
      <Pressable
        testID={testID}
        disabled={disabled}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        accessibilityRole={mode === 'single' ? 'radio' : 'checkbox'}
        accessibilityLabel={label}
        aria-checked={selected}
        accessibilityState={
          mode === 'single'
            ? { selected, checked: selected, disabled }
            : { checked: selected, disabled }
        }
        style={[
          styles.row,
          {
            minHeight: Math.max(52, minTarget),
            borderRadius: RADIUS.row,
            borderColor,
            backgroundColor,
            borderWidth,
            paddingHorizontal: SPACING.lg - compensation,
            paddingVertical: SPACING.md - compensation,
          },
        ]}
      >
        <View
          style={[
            styles.indicator,
            {
              borderRadius: mode === 'single' ? RADIUS.pill : RADIUS.xs + 2,
              borderColor:
                state === 'correct'
                  ? colors.success
                  : state === 'incorrect'
                    ? colors.danger
                    : selected
                      ? colors.accent.primary
                      : colors.border.strong,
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
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  indicator: {
    width: 24,
    height: 24,
    borderWidth: BORDER_WIDTH.focus,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flex: 1,
    minWidth: 0,
  },
});
