import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import type { PublicOptionDto, PublicQuestionDto, QuizAnswerPayload } from '@/contracts/models';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { usePressMotion } from '@/design-system/motion';
import { Icon, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useTheme } from '@/providers/ThemeProvider';

export interface BooleanQuestionProps {
  question: Extract<PublicQuestionDto, { type: 'boolean' }>;
  value: Extract<QuizAnswerPayload, { type: 'boolean' }> | undefined;
  onChange: (answer: Extract<QuizAnswerPayload, { type: 'boolean' }>) => void;
  disabled?: boolean;
}

function BooleanOptionTile({
  option,
  selected,
  disabled,
  onPress,
}: {
  option: PublicOptionDto;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressMotion({ disabled });
  const minTarget = getMinTouchTarget();

  return (
    <Animated.View style={[styles.tileWrap, animatedStyle]}>
      <Pressable
        testID={`boolean-option-${option.id}`}
        disabled={disabled}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        accessibilityRole="radio"
        accessibilityLabel={option.label}
        accessibilityState={{ selected, disabled }}
        aria-checked={selected}
        style={[
          styles.tile,
          {
            minHeight: Math.max(64, minTarget),
            borderRadius: RADIUS.row,
            borderColor: selected ? colors.accent.primary : colors.border.subtle,
            borderWidth: selected ? BORDER_WIDTH.focus : BORDER_WIDTH.thin,
            paddingHorizontal: selected ? SPACING.lg - 1 : SPACING.lg,
            paddingVertical: selected ? SPACING.md - 1 : SPACING.md,
            backgroundColor: selected ? colors.accent.subtle : colors.surface,
          },
        ]}
      >
        <Icon
          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
          size={22}
          tone={selected ? 'accent' : 'muted'}
        />
        <Text variant="cardTitle" tone={disabled ? 'muted' : selected ? 'accent' : 'primary'}>
          {option.label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

export function BooleanQuestion({
  question,
  value,
  onChange,
  disabled = false,
}: BooleanQuestionProps) {
  const { width } = useWindowSizeClass();
  const orderedOptions = [...question.options].sort((a, b) => a.position - b.position);
  const stacked = width < 340;

  return (
    <View
      testID={`boolean-question-${question.id}`}
      accessibilityRole="radiogroup"
      style={[styles.container, stacked ? styles.column : styles.row]}
    >
      {orderedOptions.map((opt) => (
        <BooleanOptionTile
          key={opt.id}
          option={opt}
          selected={value?.selectedOptionId === opt.id}
          disabled={disabled}
          onPress={() => onChange({ type: 'boolean', selectedOptionId: opt.id })}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  row: {
    flexDirection: 'row',
  },
  column: {
    flexDirection: 'column',
  },
  tileWrap: {
    flex: 1,
  },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
});
