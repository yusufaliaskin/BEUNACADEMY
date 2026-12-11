import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { LessonDetail } from '@/contracts/models';
import { Button, Icon, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';

interface LessonFooterProps {
  detail: LessonDetail;
  isCompleted: boolean;
  isCompactFooter: boolean;
  footerButtonHeight: number;
  footerBottomPad: number;
  gutter: number;
  readingMaxWidth: number;
  completeMutationPending: boolean;
  primaryLabel: string;
  surfaceElevatedColor: string;
  borderColor: string;
  successBg: string;
  successFg: string;
  onPrev: () => void;
  onNext: () => void;
  onCompleteOrQuiz: () => void;
}

export const LessonFooter = React.memo(function LessonFooter({
  detail,
  isCompleted,
  isCompactFooter,
  footerButtonHeight,
  footerBottomPad,
  gutter,
  readingMaxWidth,
  completeMutationPending,
  primaryLabel,
  surfaceElevatedColor,
  borderColor,
  successBg,
  successFg,
  onPrev,
  onNext,
  onCompleteOrQuiz,
}: LessonFooterProps) {
  return (
    <View
      style={[
        styles.bottomBar,
        {
          backgroundColor: surfaceElevatedColor,
          borderTopColor: borderColor,
          paddingBottom: footerBottomPad,
          paddingHorizontal: gutter,
        },
      ]}
    >
      <View style={[styles.bottomBarInner, { maxWidth: readingMaxWidth }]}>
        <Button
          testID="lesson-prev-btn"
          label="Önceki"
          variant="secondary"
          size="md"
          leadingIcon={isCompactFooter ? undefined : 'chevron-back'}
          disabled={!detail.previousLesson}
          onPress={onPrev}
          style={styles.footerSideBtn}
        />
        {detail.lesson.completionRule === 'view' && isCompleted ? (
          <Pressable
            testID="lesson-complete-or-quiz-btn"
            disabled
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            accessibilityState={{ disabled: true }}
            style={[
              styles.completedPill,
              {
                minHeight: footerButtonHeight,
                backgroundColor: successBg,
                borderColor: successFg,
              },
            ]}
          >
            {isCompactFooter ? null : <Icon name="checkmark-circle" size={18} color={successFg} />}
            <Text variant="button" numberOfLines={1} style={{ color: successFg }}>
              {primaryLabel}
            </Text>
          </Pressable>
        ) : (
          <Button
            testID="lesson-complete-or-quiz-btn"
            label={primaryLabel}
            size="md"
            leadingIcon={isCompactFooter ? undefined : detail.lesson.completionRule === 'quiz_pass' ? 'clipboard-outline' : 'checkmark-outline'}
            loading={completeMutationPending}
            disabled={false}
            onPress={onCompleteOrQuiz}
            style={styles.footerPrimaryBtn}
          />
        )}
        <Button
          testID="lesson-next-btn"
          label="Sonraki"
          variant="secondary"
          size="md"
          trailingIcon={isCompactFooter ? undefined : 'chevron-forward'}
          disabled={!detail.nextLesson}
          onPress={onNext}
          style={styles.footerSideBtn}
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  bottomBar: {
    paddingTop: SPACING.md,
    borderTopWidth: BORDER_WIDTH.hairline,
  },
  bottomBarInner: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  footerSideBtn: {
    flexShrink: 0,
  },
  footerPrimaryBtn: {
    flex: 1,
    minWidth: 0,
  },
  completedPill: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.control,
    borderWidth: BORDER_WIDTH.thin,
  },
});
