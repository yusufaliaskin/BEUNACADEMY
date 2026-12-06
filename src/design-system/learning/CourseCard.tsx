import React, { useEffect, useState } from 'react';
import { Animated as RNAnimated, PixelRatio, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { ELEVATION, FIGMA_REFERENCE, RADIUS, SPACING } from '@/design-system/tokens';
import { usePressMotion } from '@/design-system/motion';
import { IconButton } from '@/design-system/primitives/IconButton';
import { Progress } from '@/design-system/primitives/Progress';
import { Text } from '@/design-system/primitives/Text';
import { CourseCover } from './CourseCover';
import { courseCoverVariant } from './courseCoverVariants';
import { CourseLikeButton } from './CourseLikeButton';
import { useCourseLikeState } from './CourseLikeContext';
import { getSubjectVisual } from './subjectVisuals';

export type CourseCardVariant = 'rail' | 'grid' | 'list';

export interface CourseCardProps {
  courseId?: string;
  title: string;
  variant?: CourseCardVariant;
  categoryName?: string | null;
  categorySlug?: string | null;
  difficultyLabel?: string | null;
  coverUrl?: string | null;
  lessonCount?: number | null;
  estimatedMinutes?: number | null;
  progressPercent?: number | null;
  progressCaption?: string | null;
  actionLabel?: string;
  bookmarked?: boolean;
  onPress?: () => void;
  onBookmarkPress?: () => void;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

function buildMetadataLine(
  lessonCount?: number | null,
  estimatedMinutes?: number | null,
  difficultyLabel?: string | null,
): string | null {
  const parts: string[] = [];
  if (difficultyLabel) parts.push(difficultyLabel);
  if (typeof lessonCount === 'number' && lessonCount > 0) {
    parts.push(TR_STRINGS.learning.lessonsCount(lessonCount));
  }
  if (typeof estimatedMinutes === 'number' && estimatedMinutes > 0) {
    parts.push(TR_STRINGS.learning.durationMinutes(estimatedMinutes));
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}



/**
 * CourseCard supporting rail (240x230 Figma ref), grid, and list variants.
 * Bookmark button is an independent touch target that does not fire card onPress.
 */
export function CourseCard({
  courseId,
  title,
  variant = 'rail',
  categoryName,
  categorySlug,
  difficultyLabel,
  coverUrl,
  lessonCount,
  estimatedMinutes,
  progressPercent,
  progressCaption,
  actionLabel,
  bookmarked = false,
  onPress,
  onBookmarkPress,
  testID,
  style,
}: CourseCardProps) {
  const { colors } = useTheme();
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const pressMotion = usePressMotion({ disabled: !onPress });
  const [imageOpacity] = useState(() => new RNAnimated.Value(0));
  const pixelRatio = PixelRatio.get();
  const coverWidth: 320 | 640 | 960 = variant === 'list'
    ? 320
    : pixelRatio >= 2.5
      ? 960
      : pixelRatio >= 1.5
        ? 640
        : 320;
  const resolvedCoverUrl = courseCoverVariant(coverUrl, coverWidth);
  useEffect(() => {
    imageOpacity.setValue(0);
  }, [resolvedCoverUrl, imageOpacity]);

  const showCoverImage = Boolean(resolvedCoverUrl && failedCoverUrl !== resolvedCoverUrl);
  const coverTestID = testID ? `${testID}-cover-image` : 'course-card-cover-image';
  const metadata = buildMetadataLine(lessonCount, estimatedMinutes, difficultyLabel);
  const subject = getSubjectVisual(categorySlug ?? categoryName);
  const likeState = useCourseLikeState(courseId ?? '');
  const showLike = Boolean(courseId);
  const bookmarkLabel = bookmarked
    ? TR_STRINGS.common.bookmarkRemove
    : TR_STRINGS.common.bookmarkAdd;

  if (variant === 'list') {
    return (
      <Animated.View
        style={[
          styles.listOuter,
          ELEVATION.subtle,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border.subtle,
            borderRadius: RADIUS.row,
          },
          style,
          pressMotion.animatedStyle,
        ]}
      >
        <Pressable
          testID={testID}
          onPress={onPress}
          onPressIn={pressMotion.onPressIn}
          onPressOut={pressMotion.onPressOut}
          accessibilityRole="button"
          accessibilityLabel={title}
          style={({ pressed }) => [styles.listMain, { opacity: pressed ? 0.88 : 1 }]}
        >
          <View style={styles.listThumb}>
            <CourseCover aspectRatio={1} radius={RADIUS.md} icon={subject.icon} tone={subject.tone} compact testID={`${coverTestID}-fallback`} />
            {showCoverImage && resolvedCoverUrl ? (
              <RNAnimated.Image
                testID={coverTestID}
                source={{ uri: resolvedCoverUrl }}
                style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: RADIUS.md, opacity: imageOpacity }]}
                resizeMode="cover"
                onLoad={() => RNAnimated.timing(imageOpacity, { toValue: 1, duration: 220, useNativeDriver: true }).start()}
                onError={() => { imageOpacity.setValue(0); setFailedCoverUrl(resolvedCoverUrl); }}
              />
            ) : null}
          </View>
          <View style={styles.listBody}>
            {categoryName ? (
              <Text variant="caption" numberOfLines={1} style={{ color: colors.accent.secondary }}>
                {categoryName}
              </Text>
            ) : null}
            <Text variant="cardTitle" numberOfLines={2}>
              {title}
            </Text>
            {metadata ? (
              <Text variant="caption" tone="secondary" tabular>
                {metadata}
              </Text>
            ) : null}
            {typeof progressPercent === 'number' ? (
              <Progress value={progressPercent} showPercent height={6} />
            ) : null}
            {progressCaption ? (
              <Text variant="caption" tone="secondary" numberOfLines={1} tabular>
                {progressCaption}
              </Text>
            ) : null}
            {actionLabel ? (
              <View style={[styles.actionChip, { borderColor: colors.accent.primary }]}>
                <Text variant="caption" tone="accent">{actionLabel}</Text>
              </View>
            ) : null}
          </View>
        </Pressable>
        {showLike || onBookmarkPress ? (
          <View style={styles.listActions}>
            {showLike ? (
              <CourseLikeButton
                liked={likeState.liked}
                count={likeState.count}
                busy={likeState.busy}
                disabled={!likeState.canLike}
                onPress={() => likeState.toggleLike?.()}
                testID={testID ? `${testID}-like` : 'course-card-like'}
              />
            ) : null}
            {onBookmarkPress ? (
              <IconButton
                name={bookmarked ? 'bookmark' : 'bookmark-outline'}
                selected={bookmarked}
                accessibilityLabel={bookmarkLabel}
                onPress={onBookmarkPress}
              />
            ) : null}
          </View>
        ) : null}
      </Animated.View>
    );
  }

  const cardSizeStyle: ViewStyle =
    variant === 'rail'
      ? {
          width: FIGMA_REFERENCE.railCourseCard.width,
          height: FIGMA_REFERENCE.railCourseCard.height + 80,
        }
      : {
          flex: 1,
          minHeight: 210,
        };

  return (
    <Animated.View
      style={[
        styles.cardOuter,
        cardSizeStyle,
        ELEVATION.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border.subtle,
          borderRadius: RADIUS.card,
        },
        style,
        pressMotion.animatedStyle,
      ]}
    >
      <Pressable
        testID={testID}
        onPress={onPress}
        onPressIn={pressMotion.onPressIn}
        onPressOut={pressMotion.onPressOut}
        accessibilityRole="button"
        accessibilityLabel={title}
        style={({ pressed }) => [styles.cardPressable, { opacity: pressed ? 0.9 : 1 }]}
      >
        <View style={styles.coverWrap}>
          <View style={styles.coverInner}>
            <CourseCover aspectRatio={16 / 9} radius={RADIUS.md} icon={subject.icon} tone={subject.tone} testID={`${coverTestID}-fallback`} />
            {showCoverImage && resolvedCoverUrl ? (
              <RNAnimated.Image
                testID={coverTestID}
                source={{ uri: resolvedCoverUrl }}
                style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: RADIUS.md, opacity: imageOpacity }]}
                resizeMode="cover"
                onLoad={() => RNAnimated.timing(imageOpacity, { toValue: 1, duration: 220, useNativeDriver: true }).start()}
                onError={() => { imageOpacity.setValue(0); setFailedCoverUrl(resolvedCoverUrl); }}
              />
            ) : null}
          </View>
        </View>
        <View style={styles.cardBody}>
          {categoryName ? (
            <Text variant="caption" numberOfLines={1} style={{ color: colors.accent.secondary }}>
              {categoryName}
            </Text>
          ) : null}
          <Text variant="cardTitle" numberOfLines={2}>
            {title}
          </Text>
          {metadata ? (
            <Text variant="caption" tone="secondary" tabular>
              {metadata}
            </Text>
          ) : null}
          {typeof progressPercent === 'number' ? (
            <Progress value={progressPercent} showPercent height={6} />
          ) : null}
          {progressCaption ? (
            <Text variant="caption" tone="secondary" numberOfLines={1} tabular>
              {progressCaption}
            </Text>
          ) : null}
          {actionLabel ? (
            <View style={[styles.actionChip, { borderColor: colors.accent.primary }]}>
              <Text variant="caption" tone="accent">{actionLabel}</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
      {showLike || onBookmarkPress ? (
        <View style={styles.floatingActions}>
          {showLike ? (
            <CourseLikeButton
              liked={likeState.liked}
              count={likeState.count}
              busy={likeState.busy}
              disabled={!likeState.canLike}
              onPress={() => likeState.toggleLike?.()}
              testID={testID ? `${testID}-like` : 'course-card-like'}
            />
          ) : null}
          {onBookmarkPress ? (
            <IconButton
              name={bookmarked ? 'bookmark' : 'bookmark-outline'}
              variant="surface"
              selected={bookmarked}
              accessibilityLabel={bookmarkLabel}
              onPress={onBookmarkPress}
            />
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cardOuter: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardPressable: {
    flex: 1,
  },
  coverWrap: {
    padding: SPACING.sm,
    paddingBottom: 0,
  },
  coverInner: {
    width: '100%',
  },
  coverImg: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: RADIUS.md,
  },
  actionChip: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
  },
  cardBody: {
    padding: SPACING.md,
    gap: SPACING.xs,
    flex: 1,
    justifyContent: 'space-between',
  },
  floatingActions: {
    position: 'absolute',
    top: SPACING.sm,
    right: SPACING.sm,
    alignItems: 'flex-end',
    gap: SPACING.xs,
  },
  listActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  listOuter: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  listMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  listThumb: {
    width: 64,
    height: 64,
    overflow: 'hidden',
    borderRadius: RADIUS.md,
  },
  listBody: {
    flex: 1,
    gap: SPACING.xs,
  },
});
