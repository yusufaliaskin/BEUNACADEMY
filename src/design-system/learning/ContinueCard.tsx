import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { ELEVATION, FIGMA_REFERENCE, RADIUS, SPACING } from '@/design-system/tokens';
import { Badge } from '@/design-system/primitives/Badge';
import { Button } from '@/design-system/primitives/Button';
import { Progress } from '@/design-system/primitives/Progress';
import { Text } from '@/design-system/primitives/Text';
import { CourseCover } from './CourseCover';
import { getSubjectVisual } from './subjectVisuals';

export interface ContinueCardProps {
  courseTitle: string;
  lessonTitle: string;
  categoryName?: string | null;
  progressPercent: number;
  ctaLabel?: string;
  onContinue: () => void;
  testID?: string;
}

/**
 * Hero Continue Learning card aligned with Figma node 5157:148 (335x150 reference, flexible minHeight).
 */
export function ContinueCard({
  courseTitle,
  lessonTitle,
  categoryName,
  progressPercent,
  ctaLabel = TR_STRINGS.common.continue,
  onContinue,
  testID,
}: ContinueCardProps) {
  const { colors } = useTheme();
  const subject = getSubjectVisual(categoryName ?? courseTitle);

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        ELEVATION.card,
        {
          minHeight: FIGMA_REFERENCE.continueCard.height,
          backgroundColor: colors.surface,
          borderColor: colors.border.subtle,
          borderRadius: RADIUS.card,
        },
      ]}
    >
      <View style={styles.headRow}>
        <View style={styles.coverThumb}>
          <CourseCover aspectRatio={1} icon={subject.icon} tone={subject.tone} compact />
        </View>
        <View style={styles.headText}>
          <View style={styles.topRow}>
            {categoryName ? <Badge label={categoryName} tone="info" /> : <View />}
            <Text variant="caption" tone="accent" tabular>
              {TR_STRINGS.learning.progressPercent(progressPercent)}
            </Text>
          </View>
          <Text variant="cardTitle" numberOfLines={2}>
            {courseTitle}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            {lessonTitle}
          </Text>
        </View>
      </View>

      <Progress value={progressPercent} showPercent={false} height={6} />

      <Button label={ctaLabel} onPress={onContinue} size="md" fullWidth />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    padding: SPACING.lg,
    borderWidth: 1,
    gap: SPACING.md,
    justifyContent: 'space-between',
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
  },
  coverThumb: {
    width: 64,
    height: 64,
  },
  headText: {
    flex: 1,
    gap: 6,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
});
