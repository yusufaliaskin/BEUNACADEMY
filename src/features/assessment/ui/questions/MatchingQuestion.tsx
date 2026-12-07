import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import type { OptionId, PublicQuestionDto, QuizAnswerPayload } from '@/contracts/models';
import { usePressMotion } from '@/design-system/motion';
import { Badge, Card, IconButton, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, LAYOUT_SPACING, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useTheme } from '@/providers/ThemeProvider';

export interface MatchingQuestionProps {
  question: Extract<PublicQuestionDto, { type: 'matching' }>;
  value: Extract<QuizAnswerPayload, { type: 'matching' }> | undefined;
  onChange: (answer: Extract<QuizAnswerPayload, { type: 'matching' }>) => void;
  disabled?: boolean;
}

function MatchingTargetChip({
  targetLabel,
  activePromptSelected,
  usedCount,
  disabled,
  minTarget,
  onPress,
}: {
  targetLabel: string;
  activePromptSelected: boolean;
  usedCount: number;
  disabled: boolean;
  minTarget: number;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const press = usePressMotion({ disabled });

  return (
    <Animated.View style={press.animatedStyle}>
      <Pressable
        testID={`matching-target-${targetLabel}`}
        disabled={disabled}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        accessibilityRole="button"
        accessibilityLabel={`Hedef: ${targetLabel}`}
        accessibilityState={{ disabled }}
        style={[
          styles.targetBtn,
          {
            minHeight: minTarget,
            borderRadius: RADIUS.control,
            borderColor: activePromptSelected ? colors.accent.primary : colors.border.strong,
            backgroundColor: usedCount > 0 ? colors.accent.subtle : colors.surface,
          },
        ]}
      >
        <Text variant="label" tone={usedCount > 0 ? 'accent' : 'primary'}>
          {targetLabel}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/**
 * Tap-to-match & accessible pair selector supporting target highlighting,
 * rollback on invalid target selection, and clearing individual pairs.
 */
export function MatchingQuestion({
  question,
  value,
  onChange,
  disabled = false,
}: MatchingQuestionProps) {
  const { colors } = useTheme();
  const [activePromptId, setActivePromptId] = useState<OptionId | null>(null);
  const [helperNotice, setHelperNotice] = useState<string | null>(null);

  const pairs = value?.pairs ?? {};
  const orderedPrompts = [...question.prompts].sort((a, b) => a.position - b.position);
  const minTarget = getMinTouchTarget();

  const handleSelectPrompt = (promptId: OptionId) => {
    if (disabled) return;
    setHelperNotice(null);
    setActivePromptId((prev) => (prev === promptId ? null : promptId));
  };

  const handleSelectTarget = (targetLabel: string) => {
    if (disabled) return;
    if (!activePromptId) {
      setHelperNotice('Önce eşleştirmek istediğiniz kavramı seçin.');
      return;
    }

    const nextPairs: Record<OptionId, string> = {
      ...pairs,
      [activePromptId]: targetLabel,
    };
    setActivePromptId(null);
    setHelperNotice(null);
    onChange({ type: 'matching', pairs: nextPairs });
  };

  const handleClearPair = (promptId: OptionId) => {
    if (disabled) return;
    const nextPairs: Record<OptionId, string> = {};
    for (const [k, v] of Object.entries(pairs)) {
      if (k !== promptId) {
        nextPairs[k] = v;
      }
    }
    onChange({ type: 'matching', pairs: nextPairs });
  };

  return (
    <View testID={`matching-question-${question.id}`} style={styles.container}>
      <Text variant="caption" tone="secondary">
        Bir kavram seçip ardından aşağıdaki hedef etikete dokunarak eşleştirin.
      </Text>

      {helperNotice ? (
        <Text variant="caption" tone="warning" accessibilityRole="alert">
          {helperNotice}
        </Text>
      ) : null}

      <View style={styles.section}>
        <Text variant="label" tone="secondary">
          Kavramlar
        </Text>
        {orderedPrompts.map((prompt) => {
          const isActive = activePromptId === prompt.id;
          const assignedTarget = pairs[prompt.id];
          return (
            <View key={prompt.id} style={styles.promptRow}>
              <Card
                testID={`matching-prompt-${prompt.id}`}
                onPress={() => handleSelectPrompt(prompt.id)}
                accessibilityLabel={`${prompt.label}${assignedTarget ? `, eşleşen: ${assignedTarget}` : ', eşleştirilmedi'}`}
                style={[
                  styles.promptCard,
                  {
                    borderColor: isActive
                      ? colors.accent.primary
                      : assignedTarget
                        ? colors.success
                        : colors.border.subtle,
                    borderWidth: isActive ? BORDER_WIDTH.focus : BORDER_WIDTH.thin,
                    padding: isActive ? LAYOUT_SPACING.cardPadding - 1 : LAYOUT_SPACING.cardPadding,
                    backgroundColor: isActive ? colors.accent.subtle : colors.surface,
                  },
                ]}
              >
                <View style={styles.flex1}>
                  <Text variant="cardTitle">{prompt.label}</Text>
                  {assignedTarget ? (
                    <View style={styles.assignedRow}>
                      <Badge label={assignedTarget} tone="success" icon="link-outline" />
                    </View>
                  ) : (
                    <Text variant="caption" tone={isActive ? 'accent' : 'muted'}>
                      {isActive ? 'Hedef seçin...' : 'Eşleştirilmedi'}
                    </Text>
                  )}
                </View>
              </Card>

              {/* Sibling, not a child: a pressable inside the prompt pressable renders
                  nested <button> elements on web and makes the clear tap unreliable. */}
              {assignedTarget ? (
                <IconButton
                  testID={`matching-clear-${prompt.id}`}
                  name="close-circle-outline"
                  accessibilityLabel={`${prompt.label} eşleşmesini kaldır`}
                  disabled={disabled}
                  onPress={() => handleClearPair(prompt.id)}
                />
              ) : null}
            </View>
          );
        })}
      </View>

      <View style={styles.section}>
        <Text variant="label" tone="secondary">
          Hedefler
        </Text>
        <View style={styles.targetsWrap}>
          {question.targetLabels.map((targetLabel) => {
            const usedCount = Object.values(pairs).filter((val) => val === targetLabel).length;
            return (
              <MatchingTargetChip
                key={targetLabel}
                targetLabel={targetLabel}
                activePromptSelected={Boolean(activePromptId)}
                usedCount={usedCount}
                disabled={disabled}
                minTarget={minTarget}
                onPress={() => handleSelectTarget(targetLabel)}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  section: {
    gap: SPACING.sm,
  },
  promptRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: SPACING.sm,
  },
  promptCard: {
    flex: 1,
  },
  flex1: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
  assignedRow: {
    marginTop: SPACING.xs,
  },
  targetsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  targetBtn: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderWidth: BORDER_WIDTH.thin,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
