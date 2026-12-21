import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import {
  BORDER_WIDTH,
  FIGMA_REFERENCE,
  LAYOUT_SPACING,
  RADIUS,
  SPACING,
  getElevationStyle,
} from '@/design-system/tokens';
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
  const { colors, resolvedMode, fontScale } = useTheme();
  const subject = getSubjectVisual(categoryName ?? courseTitle);
  const stackAction = fontScale >= 1.3;

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        getElevationStyle('card', resolvedMode),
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
            <Text variant="metadata" tone="accent" tabular>
              {TR_STRINGS.learning.progressPercent(progressPercent)}
            </Text>
          </View>
          <Text variant="cardTitle" numberOfLines={2} ellipsizeMode="tail">
            {courseTitle}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={1} ellipsizeMode="tail">
            {lessonTitle}
          </Text>
        </View>
      </View>

      <View style={[styles.actionRow, stackAction && styles.actionRowStacked]}>
        <View style={styles.progressWrap}>
          <Progress value={progressPercent} showPercent={false} height={6} />
        </View>
        <View style={stackAction ? undefined : styles.ctaWrap}>
          <Button label={ctaLabel} onPress={onContinue} size="md" fullWidth={stackAction} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    padding: LAYOUT_SPACING.cardPadding,
    borderWidth: BORDER_WIDTH.thin,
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
    borderRadius: RADIUS.md,
    overflow: 'hidden',
  },
  headText: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  actionRowStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: SPACING.sm,
  },
  progressWrap: {
    flex: 1,
    minWidth: 0,
  },
  ctaWrap: {
    flexShrink: 0,
  },
});
