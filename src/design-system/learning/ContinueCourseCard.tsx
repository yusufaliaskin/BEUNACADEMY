import React, { useEffect, useState } from 'react';
import { Animated as RNAnimated, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { ELEVATION, RADIUS, SPACING } from '@/design-system/tokens';
import { usePressMotion } from '@/design-system/motion';
import { Progress } from '@/design-system/primitives/Progress';
import { Text } from '@/design-system/primitives/Text';
import { CourseCover } from './CourseCover';
import { courseCoverVariant } from './courseCoverVariants';
import { getSubjectVisual } from './subjectVisuals';

export interface ContinueCourseCardProps {
  readonly title: string;
  readonly lessonTitle?: string | null;
  readonly categoryName?: string | null;
  readonly categorySlug?: string | null;
  readonly coverUrl?: string | null;
  readonly progressPercent: number;
  readonly completedLessons?: number | null;
  readonly totalLessons?: number | null;
  readonly completed?: boolean;
  readonly width?: number;
  readonly onPress: () => void;
  readonly testID?: string;
}

const BASE_HEIGHT = 142;
const BASE_WIDTH = 268;

function ctaLabel(completed: boolean, progressPercent: number): string {
  if (completed) return 'İncele';
  return progressPercent > 0 ? 'Devam Et' : 'Başla';
}

/**
 * Compact enrolled-course card for the Home carousel.
 *
 * Unlike the catalog CourseCard this is a fully horizontal layout: a small fixed
 * cover on the left and course metadata plus a compact CTA on the right. It keeps
 * a bounded height so the carousel cannot dominate the Home screen. The whole card
 * is one press target (no nested buttons), so the like/bookmark controls of the
 * catalog card cannot conflict with its navigation action.
 */
export function ContinueCourseCard({
  title,
  lessonTitle,
  categoryName,
  categorySlug,
  coverUrl,
  progressPercent,
  completedLessons,
  totalLessons,
  completed = false,
  width = BASE_WIDTH,
  onPress,
  testID,
}: ContinueCourseCardProps) {
  const { colors, fontScale } = useTheme();
  const pressMotion = usePressMotion({ disabled: false });
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const [imageOpacity] = useState(() => new RNAnimated.Value(0));
  const resolvedCoverUrl = courseCoverVariant(coverUrl, 320);
  const showCoverImage = Boolean(resolvedCoverUrl && failedCoverUrl !== resolvedCoverUrl);
  const subject = getSubjectVisual(categorySlug ?? categoryName ?? title);
  const action = ctaLabel(completed, progressPercent);
  const height = Math.min(220, Math.round(BASE_HEIGHT + Math.max(0, fontScale - 1) * 48));
  const lessonProgress =
    typeof totalLessons === 'number' && totalLessons > 0 && typeof completedLessons === 'number'
      ? `${completedLessons}/${totalLessons} ders`
      : null;

  useEffect(() => {
    imageOpacity.setValue(0);
  }, [resolvedCoverUrl, imageOpacity]);

  return (
    <Animated.View style={[pressMotion.animatedStyle, { width }]}>
      <Pressable
        testID={testID}
        onPress={onPress}
        onPressIn={pressMotion.onPressIn}
        onPressOut={pressMotion.onPressOut}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${action}, %${progressPercent}`}
        style={({ pressed }) => [
          styles.card,
          ELEVATION.subtle,
          {
            height,
            backgroundColor: colors.surface,
            borderColor: colors.border.subtle,
            opacity: pressed ? 0.9 : 1,
          },
        ]}
      >
        <View style={styles.cover}>
          <CourseCover aspectRatio={1} radius={RADIUS.md} icon={subject.icon} tone={subject.tone} compact />
          {showCoverImage && resolvedCoverUrl ? (
            <RNAnimated.Image
              source={{ uri: resolvedCoverUrl }}
              style={[styles.coverImage, { opacity: imageOpacity }]}
              resizeMode="cover"
              onLoad={() => RNAnimated.timing(imageOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start()}
              onError={() => { imageOpacity.setValue(0); setFailedCoverUrl(resolvedCoverUrl); }}
            />
          ) : null}
        </View>

        <View style={styles.body}>
          <Text variant="cardTitle" numberOfLines={2}>
            {title}
          </Text>
          {lessonTitle ? (
            <Text variant="caption" tone="secondary" numberOfLines={1}>
              {lessonTitle}
            </Text>
          ) : null}

          <View style={styles.progressBlock}>
            <View style={styles.progressRow}>
              <Text variant="caption" tone="secondary" tabular numberOfLines={1}>
                {lessonProgress ?? '%0 tamamlandı'}
              </Text>
              <Text variant="caption" tone="accent" tabular>
                %{progressPercent}
              </Text>
            </View>
            <Progress value={progressPercent} showPercent={false} height={4} />
          </View>

          <View style={styles.footer}>
            <View style={[styles.cta, { backgroundColor: colors.accent.fill }]}>
              <Text variant="caption" style={{ color: colors.accent.onFill }}>
                {action}
              </Text>
            </View>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: SPACING.md,
    padding: SPACING.md,
    borderWidth: 1,
    borderRadius: RADIUS.row,
  },
  cover: {
    width: 72,
    height: 72,
    borderRadius: RADIUS.md,
    overflow: 'hidden',
    alignSelf: 'flex-start',
  },
  coverImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADIUS.md,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  progressBlock: {
    marginTop: SPACING.xs,
    gap: 4,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  footer: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'flex-start',
    marginTop: SPACING.xs,
  },
  cta: {
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
  },
});
