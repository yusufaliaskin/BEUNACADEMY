import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import type { OptionId, PublicOptionDto, PublicQuestionDto, QuizAnswerPayload } from '@/contracts/models';
import { seededShuffle } from '@/features/assessment/domain/canonicalHash';
import { SPRING_PRESETS, useMotionConfig } from '@/design-system/motion';
import { Button, Card, Icon, IconButton, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { useTheme } from '@/providers/ThemeProvider';

/** Vertical gap between ordering rows (single source for list `gap` and settle geometry). */
const ROW_GAP = SPACING.sm;
/** Minimum drag distance that can move a row by one slot. */
const MIN_DRAG_STEP = 48;

export interface OrderingQuestionProps {
  question: Extract<PublicQuestionDto, { type: 'ordering' }>;
  value: Extract<QuizAnswerPayload, { type: 'ordering' }> | undefined;
  onChange: (answer: Extract<QuizAnswerPayload, { type: 'ordering' }>) => void;
  disabled?: boolean;
}

function DraggableOrderingRow({
  item,
  index,
  total,
  disabled,
  onMoveUp,
  onMoveDown,
  onDragReorder,
}: {
  item: PublicOptionDto;
  index: number;
  total: number;
  disabled: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDragReorder: (stepDelta: number) => void;
}) {
  const { colors } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const [rowHeight, setRowHeight] = useState(64);
  const [isDragging, setIsDragging] = useState(false);
  // Follows the finger 1:1 while dragging, then springs back to 0 as the settle/rollback.
  const dragOffset = useSharedValue(0);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!disabled && !reduceMotion)
        .onStart(() => {
          // Latest gesture wins: a running settle must not fight the finger.
          cancelAnimation(dragOffset);
          runOnJS(setIsDragging)(true);
        })
        .onUpdate((e) => {
          dragOffset.set(e.translationY);
        })
        .onEnd((e) => {
          const step = Math.round(e.translationY / Math.max(MIN_DRAG_STEP, rowHeight));
          runOnJS(setIsDragging)(false);

          // Keep the visual offset relative to the row's *new* slot so the spring reads as a settle.
          const maxDown = total - 1 - index;
          const maxUp = index;
          const appliedStep = Math.max(-maxUp, Math.min(maxDown, step));
          const residual = e.translationY - appliedStep * (rowHeight + ROW_GAP);

          if (reduceMotion) {
            dragOffset.set(0);
          } else {
            dragOffset.set(residual);
            dragOffset.set(withSpring(0, SPRING_PRESETS.reorder));
          }

          if (step !== 0) {
            runOnJS(onDragReorder)(step);
          }
        })
        .onFinalize((_e, success) => {
          runOnJS(setIsDragging)(false);
          // Interrupted/failed gesture (no onEnd) still returns the row home without reordering.
          if (!success) {
            if (reduceMotion) {
              dragOffset.set(0);
            } else {
              dragOffset.set(withSpring(0, SPRING_PRESETS.reorder));
            }
          }
        }),
    [disabled, dragOffset, index, onDragReorder, reduceMotion, rowHeight, total],
  );

  const animatedRowStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: reduceMotion ? 0 : dragOffset.value }],
  }));

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        onLayout={(e) => {
          const measured = e.nativeEvent.layout.height;
          if (measured > 0) setRowHeight(measured);
        }}
        style={[animatedRowStyle]}
      >
        <Card
          testID={`ordering-row-${item.id}`}
          elevated={isDragging}
          style={[
            styles.rowCard,
            isDragging ? { borderColor: colors.accent.primary, borderWidth: BORDER_WIDTH.focus } : undefined,
          ]}
        >
          <View style={styles.rowLeft}>
            <Icon name="reorder-three-outline" size={22} tone="muted" />
            <View style={[styles.orderNum, { backgroundColor: colors.accent.subtle }]}>
              <Text variant="label" tone="accent" tabular>
                {index + 1}
              </Text>
            </View>
            <Text variant="body" style={styles.flex1}>
              {item.label}
            </Text>
          </View>

          <View style={styles.a11yButtons}>
            <IconButton
              testID={`ordering-move-up-${item.id}`}
              name="arrow-up"
              accessibilityLabel={`${item.label} öğesini yukarı taşı`}
              disabled={disabled || index === 0}
              size={20}
              onPress={onMoveUp}
            />
            <IconButton
              testID={`ordering-move-down-${item.id}`}
              name="arrow-down"
              accessibilityLabel={`${item.label} öğesini aşağı taşı`}
              disabled={disabled || index === total - 1}
              size={20}
              onPress={onMoveDown}
            />
          </View>
        </Card>
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * Ordering question seeded via `seededShuffle(items, question.id)` so initial order
 * never leaks canonical solution, paired with TalkBack/VoiceOver Up/Down buttons.
 */
export function OrderingQuestion({
  question,
  value,
  onChange,
  disabled = false,
}: OrderingQuestionProps) {
  const initialOrderedIds = useMemo(
    () => seededShuffle(question.items, question.id).map((item) => item.id),
    [question.id, question.items],
  );

  const itemById = useMemo(() => {
    const map = new Map<OptionId, PublicOptionDto>();
    for (const item of question.items) {
      map.set(item.id, item);
    }
    return map;
  }, [question.items]);

  const currentIds = useMemo(() => {
    if (!value?.orderedOptionIds || value.orderedOptionIds.length !== question.items.length) {
      return initialOrderedIds;
    }
    const valid = value.orderedOptionIds.every((id) => itemById.has(id));
    return valid ? [...value.orderedOptionIds] : initialOrderedIds;
  }, [initialOrderedIds, itemById, question.items.length, value]);

  const moveItem = useCallback(
    (fromIndex: number, toIndex: number) => {
      const clampedTo = Math.max(0, Math.min(currentIds.length - 1, toIndex));
      if (fromIndex === clampedTo) return;
      const next = [...currentIds];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return;
      next.splice(clampedTo, 0, moved);
      onChange({ type: 'ordering', orderedOptionIds: next });
    },
    [currentIds, onChange],
  );

  return (
    <View testID={`ordering-question-${question.id}`} style={styles.container}>
      <Text variant="caption" tone="secondary">
        Öğeleri sürükleyerek veya Yukarı/Aşağı düğmeleriyle sıralayın.
      </Text>

      <View style={styles.list}>
        {currentIds.map((id, index) => {
          const item = itemById.get(id);
          if (!item) return null;
          return (
            <DraggableOrderingRow
              key={item.id}
              item={item}
              index={index}
              total={currentIds.length}
              disabled={disabled}
              onMoveUp={() => moveItem(index, index - 1)}
              onMoveDown={() => moveItem(index, index + 1)}
              onDragReorder={(stepDelta) => moveItem(index, index + stepDelta)}
            />
          );
        })}
      </View>

      {!value ? (
        <Button
          testID={`ordering-confirm-${question.id}`}
          label="Mevcut Sırayı Onayla"
          variant="secondary"
          size="md"
          disabled={disabled}
          onPress={() => onChange({ type: 'ordering', orderedOptionIds: currentIds })}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  list: {
    gap: ROW_GAP,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  rowLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  orderNum: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: {
    flex: 1,
    minWidth: 0,
  },
  a11yButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
});
