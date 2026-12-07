import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { PublicQuestionDto, QuizAnswerPayload } from '@/contracts/models';
import { Text, TextField } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export interface FillBlankQuestionProps {
  question: Extract<PublicQuestionDto, { type: 'fill' }>;
  value: Extract<QuizAnswerPayload, { type: 'fill' }> | undefined;
  onChange: (answer: Extract<QuizAnswerPayload, { type: 'fill' }>) => void;
  onClear?: () => void;
  disabled?: boolean;
}

export function FillBlankQuestion({
  question,
  value,
  onChange,
  onClear,
  disabled = false,
}: FillBlankQuestionProps) {
  const currentText = value?.text ?? '';
  const hasOnlyWhitespace = currentText.length > 0 && currentText.trim().length === 0;

  const handleChangeText = (next: string) => {
    if (next.length === 0 && onClear) {
      onClear();
      return;
    }
    onChange({ type: 'fill', text: next });
  };

  return (
    <View testID={`fill-question-${question.id}`} style={styles.container}>
      <TextField
        testID="fill-blank-input"
        label="Yanıtınız"
        placeholder={question.placeholder ?? 'Yanıtınızı yazın...'}
        value={currentText}
        onChangeText={handleChangeText}
        editable={!disabled}
        maxLength={question.maxLength}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        reserveMessageSpace
        error={hasOnlyWhitespace ? 'Boşluk alanı yalnızca boşluk karakteri olamaz.' : null}
        helperText={
          question.caseSensitive
            ? 'Büyük/küçük harf duyarlıdır.'
            : 'Büyük/küçük harf duyarlı değildir (Türkçe karakterler desteklenir).'
        }
      />
      <Text variant="caption" tone="muted" align="right" tabular>
        {currentText.length} / {question.maxLength}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.xs,
  },
});
