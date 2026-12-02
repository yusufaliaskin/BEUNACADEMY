import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { PublicQuestionDto, QuizAnswerPayload } from '@/contracts/models';
import { QuizOption } from '@/design-system/learning';
import { SPACING } from '@/design-system/tokens';

export interface SingleChoiceQuestionProps {
  question: Extract<PublicQuestionDto, { type: 'single' }>;
  value: Extract<QuizAnswerPayload, { type: 'single' }> | undefined;
  onChange: (answer: Extract<QuizAnswerPayload, { type: 'single' }>) => void;
  disabled?: boolean;
}

export function SingleChoiceQuestion({
  question,
  value,
  onChange,
  disabled = false,
}: SingleChoiceQuestionProps) {
  const orderedOptions = [...question.options].sort((a, b) => a.position - b.position);

  return (
    <View
      testID={`single-question-${question.id}`}
      accessibilityRole="radiogroup"
      style={styles.list}
    >
      {orderedOptions.map((opt) => (
        <QuizOption
          key={opt.id}
          testID={`single-option-${opt.id}`}
          label={opt.label}
          mode="single"
          selected={value?.selectedOptionId === opt.id}
          disabled={disabled}
          onPress={() => onChange({ type: 'single', selectedOptionId: opt.id })}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: SPACING.sm,
  },
});
