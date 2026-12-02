import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { PublicQuestionDto, QuizAnswerPayload } from '@/contracts/models';
import { QuizOption } from '@/design-system/learning';
import { Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export interface MultipleChoiceQuestionProps {
  question: Extract<PublicQuestionDto, { type: 'multiple' }>;
  value: Extract<QuizAnswerPayload, { type: 'multiple' }> | undefined;
  onChange: (answer: Extract<QuizAnswerPayload, { type: 'multiple' }>) => void;
  disabled?: boolean;
}

export function MultipleChoiceQuestion({
  question,
  value,
  onChange,
  disabled = false,
}: MultipleChoiceQuestionProps) {
  const orderedOptions = [...question.options].sort((a, b) => a.position - b.position);
  const selectedIds = value?.selectedOptionIds ?? [];
  const selectedSet = new Set(selectedIds);
  const minSel = Math.max(1, question.minSelections);
  const maxSel = Math.max(minSel, question.maxSelections);

  const handleToggle = (optionId: string) => {
    if (selectedSet.has(optionId)) {
      onChange({
        type: 'multiple',
        selectedOptionIds: selectedIds.filter((id) => id !== optionId),
      });
      return;
    }

    if (selectedIds.length >= maxSel) {
      return;
    }

    onChange({
      type: 'multiple',
      selectedOptionIds: [...selectedIds, optionId],
    });
  };

  return (
    <View testID={`multiple-question-${question.id}`} style={styles.list}>
      <Text variant="caption" tone="secondary">
        En az {minSel}, en fazla {maxSel} seçenek belirleyin ({selectedIds.length}/{maxSel} seçili).
      </Text>
      {orderedOptions.map((opt) => (
        <QuizOption
          key={opt.id}
          testID={`multi-option-${opt.id}`}
          label={opt.label}
          mode="multiple"
          selected={selectedSet.has(opt.id)}
          disabled={disabled}
          onPress={() => handleToggle(opt.id)}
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
