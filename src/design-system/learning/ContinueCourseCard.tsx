import React, { useEffect, useState } from 'react';
import { Animated as RNAnimated, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { useLanguage } from '@/localization/languageStore';
import { getLearningStrings } from '@/localization/learningStrings';
import {
  BORDER_WIDTH,
  LAYOUT_SPACING,
  RADIUS,
  SPACING,
  getElevationStyle,
} from '@/design-system/tokens';
import { useMotionConfig, usePressMotion } from '@/design-system/motion';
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

const BASE_HEIGHT = 168;
const BASE_WIDTH = 268;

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
  const { colors, resolvedMode, fontScale } = useTheme();
  const language = useLanguage();
  const strings = getLearningStrings(language);
  const { reduceMotion, durationFor } = useMotionConfig();
  const pressMotion = usePressMotion({ disabled: false });
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const [imageOpacity] = useState(() => new RNAnimated.Value(0));
  const resolvedCoverUrl = courseCoverVariant(coverUrl, 320);
  const showCoverImage = Boolean(resolvedCoverUrl && failedCoverUrl !== resolvedCoverUrl);
  const subject = getSubjectVisual(categorySlug ?? categoryName ?? title);
  const action = completed
    ? strings.review
    : progressPercent > 0
      ? strings.continue
      : strings.start;
  const minHeight = Math.min(220, Math.round(BASE_HEIGHT + Math.max(0, fontScale - 1) * 48));
  const lessonProgress =
    typeof totalLessons === 'number' && totalLessons > 0 && typeof completedLessons === 'number'
      ? strings.lessonsProgress(completedLessons, totalLessons)
      : null;
  const secondaryLine = completed ? strings.completedCourse : lessonTitle;

  useEffect(() => {
    imageOpacity.setValue(0);
    return () => {
      imageOpacity.stopAnimation();
    };
  }, [resolvedCoverUrl, imageOpacity]);

  return (
    <Animated.View style={[pressMotion.animatedStyle, { width }]}>
      <Pressable
        testID={testID}
        onPress={onPress}
        onPressIn={pressMotion.onPressIn}
        onPressOut={pressMotion.onPressOut}
        accessibilityRole="button"
        accessibilityLabel={Platform.OS === 'web' ? undefined : strings.cardAccessibility(title, action, progressPercent)}
        style={[
          styles.card,
          getElevationStyle('card', resolvedMode),
          {
            minHeight,
            backgroundColor: colors.surface,
            borderColor: colors.border.subtle,
          },
        ]}
      >
        <View aria-hidden={Platform.OS === 'web' ? true : undefined} style={styles.cover}>
          <CourseCover aspectRatio={1} radius={RADIUS.md} icon={subject.icon} tone={subject.tone} compact />
          {showCoverImage && resolvedCoverUrl ? (
            <RNAnimated.Image
              source={{ uri: resolvedCoverUrl }}
              style={[styles.coverImage, { opacity: imageOpacity }]}
              resizeMode="cover"
              onLoad={() => {
                if (reduceMotion) {
                  imageOpacity.setValue(1);
                  return;
                }
                RNAnimated.timing(imageOpacity, {
                  toValue: 1,
                  duration: durationFor('contentReveal'),
                  useNativeDriver: true,
                }).start();
              }}
              onError={() => { imageOpacity.setValue(0); setFailedCoverUrl(resolvedCoverUrl); }}
            />
          ) : null}
        </View>

        <View style={styles.body}>
          <View style={styles.headerBlock}>
            <Text variant="cardTitle" numberOfLines={2} ellipsizeMode="tail">
              {title}
            </Text>
            {secondaryLine ? (
              <Text variant="caption" tone="secondary" numberOfLines={1} ellipsizeMode="tail">
                {secondaryLine}
              </Text>
            ) : null}
          </View>

          <View style={styles.bottomSection}>
            <View style={styles.progressBlock}>
              <View style={styles.progressRow}>
                {lessonProgress ? (
                  <Text variant="metadata" tone="secondary" tabular numberOfLines={1}>
                    {lessonProgress}
                  </Text>
                ) : (
                  <View />
                )}
                <Text variant="metadata" tone="accent" tabular>
                  {strings.percent(progressPercent)}
                </Text>
              </View>
              <Progress value={progressPercent} showPercent={false} height={5} />
            </View>

            <View style={styles.footer}>
              <View style={[styles.cta, { backgroundColor: colors.primaryAction.background }]}>
                <Text variant="caption" style={{ color: colors.primaryAction.foreground, fontWeight: '600' }}>
                  {action}
                </Text>
              </View>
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
    padding: LAYOUT_SPACING.cardPadding,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.card,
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
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  headerBlock: {
    gap: 2,
  },
  bottomSection: {
    flexShrink: 0,
    gap: SPACING.sm,
  },
  progressBlock: {
    flexShrink: 0,
    gap: SPACING.xs,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  footer: {
    flexShrink: 0,
    alignItems: 'flex-start',
  },
  cta: {
    borderRadius: RADIUS.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
  },
});
