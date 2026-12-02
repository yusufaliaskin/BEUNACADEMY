import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import type { CourseModule, LessonId, LessonSummary } from '@/contracts/models';
import { LessonRow, type LessonRowStatus, ModuleHeader } from '@/design-system/learning';
import { MOTION_DURATION, SPACING } from '@/design-system/tokens';
import { useAccordionMotion, useMotionConfig } from '@/design-system/motion';

export interface ModuleAccordionProps {
  index: number;
  module: CourseModule & { readonly lessons: readonly LessonSummary[] };
  expanded: boolean;
  onToggle: () => void;
  isEnrolled: boolean;
  completedLessonIds: readonly LessonId[];
  activeLessonId?: LessonId | null;
  onLessonPress?: (lesson: LessonSummary) => void;
  testID?: string;
}

function resolveLessonStatus(
  lesson: LessonSummary,
  isEnrolled: boolean,
  completedSet: ReadonlySet<LessonId>,
  activeLessonId?: LessonId | null,
): LessonRowStatus {
  if (completedSet.has(lesson.id)) return 'completed';
  if (activeLessonId && lesson.id === activeLessonId) return 'active';
  if (!isEnrolled && !lesson.preview) return 'locked';
  return 'default';
}

/**
 * Accessible collapsible module accordion displaying lesson numbers and locked/completed/active states.
 */
export function ModuleAccordion({
  index,
  module,
  expanded,
  onToggle,
  isEnrolled,
  completedLessonIds,
  activeLessonId,
  onLessonPress,
  testID,
}: ModuleAccordionProps) {
  const completedSet = React.useMemo(
    () => new Set(completedLessonIds),
    [completedLessonIds],
  );
  const { reduceMotion } = useMotionConfig();
  const { chevronStyle } = useAccordionMotion(expanded);

  return (
    <Animated.View
      style={styles.container}
      testID={testID}
      layout={reduceMotion ? undefined : LinearTransition.duration(MOTION_DURATION.accordion.default)}
    >
      <ModuleHeader
        index={index}
        title={module.name}
        lessonCount={module.lessons.length}
        expanded={expanded}
        onToggle={onToggle}
        chevronStyle={chevronStyle as unknown as StyleProp<ViewStyle>}
        testID={testID ? `${testID}-header` : undefined}
      />

      {expanded ? (
        <Animated.View
          style={styles.lessonsList}
          entering={reduceMotion ? undefined : FadeIn.duration(MOTION_DURATION.contentReveal.default)}
          exiting={reduceMotion ? undefined : FadeOut.duration(MOTION_DURATION.press.max)}
        >
          {module.lessons.map((lesson, lessonIdx) => {
            const status = resolveLessonStatus(
              lesson,
              isEnrolled,
              completedSet,
              activeLessonId,
            );
            const isLocked = status === 'locked';
            return (
              <LessonRow
                key={lesson.id}
                index={lessonIdx + 1}
                title={lesson.title}
                type={lesson.type}
                durationMinutes={lesson.estimatedMinutes}
                status={status}
                onPress={!isLocked && onLessonPress ? () => onLessonPress(lesson) : undefined}
                testID={`lesson-row-${lesson.id}`}
              />
            );
          })}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.sm,
  },
  lessonsList: {
    gap: SPACING.sm,
    paddingLeft: SPACING.sm,
  },
});
