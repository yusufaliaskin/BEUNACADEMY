import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AppError } from '@/contracts/errors';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { usePublicCourse } from '@/features/courses/hooks/useCatalogBrowse';
import { useSafeBack } from '@/design-system/navigation/useSafeBack';
import { useCourseDetail } from '@/features/courses/hooks/useCatalog';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { SharedPublicCatalogRepository } from '@/features/courses/data/sharedPublicCatalogRepository';
import { sanitizeLessonBlocks } from '@/features/learning/domain/lessonContent';
import { LessonBlockRenderer } from '@/features/learning/ui/LessonBlockRenderer';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import {
  DIFFICULTY_LABELS,
  getDefaultCatalogRepo,
} from '@/features/discovery/ui/catalogUiHelpers';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  OfflineBanner,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { CourseCover, getSubjectVisual } from '@/design-system/learning';
import { CourseLikeButton } from '@/design-system/learning/CourseLikeButton';
import { useCourseLikeState } from '@/design-system/learning/CourseLikeContext';
import { courseCoverVariant } from '@/design-system/learning/courseCoverVariants';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';

function isNetworkFailure(error: Error | null): boolean {
  return error instanceof AppError && error.code === 'NETWORK';
}

export interface CoursePreviewScreenProps {
  readonly slug: string;
  readonly previewRepo?: PublicCatalogRepository | null;
}

/**
 * Guest-accessible course preview: public catalog metadata + the first published
 * sample lesson (written, code, image, or embedded media blocks when provided).
 */
export function CoursePreviewScreen({ slug, previewRepo }: CoursePreviewScreenProps) {
  const router = useRouter();
  const goBack = useSafeBack();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const services = useOptionalAppServices();
  const repo: PublicCatalogRepository = previewRepo ?? services?.publicCatalog ?? new SharedPublicCatalogRepository();
  const accountId = session?.user.id ?? null;
  const catalogRepo = services?.catalog ?? getDefaultCatalogRepo();
  const enrolledCourseQuery = useCourseDetail(catalogRepo, accountId, slug, { enabled: Boolean(accountId) });
  const enrolled = Boolean(enrolledCourseQuery.data?.enrollment);
  const completed = Boolean(enrolledCourseQuery.data?.progress?.completedAt);

  const [gateVisible, setGateVisible] = useState(false);

  const courseQuery = usePublicCourse(repo, slug);
  const previewQuery = useQuery({
    queryKey: ['catalog-browse', 'public', 'preview', slug],
    enabled: Boolean(repo?.getPreview) && slug.length > 0,
    queryFn: async () => {
      const result = await repo!.getPreview!(slug);
      if (!result.ok) throw result.error;
      return result.data;
    },
    retry: false,
  });
  const course = courseQuery.data;
  const showCourseSkeleton = useDelayedLoading(courseQuery.isLoading);
  const likeState = useCourseLikeState(course?.id ?? '');

  const blocks = useMemo(() => {
    const data = previewQuery.data;
    if (!data?.available || !data.lesson) return [];
    return sanitizeLessonBlocks(
      data.blocks.map((block) => ({ ...block, lessonId: data.lesson!.id })),
    );
  }, [previewQuery.data]);

  const ctaLabel = !accountId ? 'Kursa Katıl' : completed ? 'Kursu İncele' : enrolled ? 'Kursa Devam Et' : 'Kursa Başla';

  const openEnrollFlow = () => {
    if (!accountId) {
      setGateVisible(true);
      return;
    }
    router.push(`/course/${slug}`);
  };

  const showOfflineBanner = isNetworkFailure(courseQuery.error) || isNetworkFailure(previewQuery.error);

  return (
    <Screen scroll maxWidth="reading" testID="course-preview-screen">
      <Header
        title="Kurs Önizlemesi"
        showBack
        onBack={goBack}
        rightSlot={course ? (
          <CourseLikeButton
            liked={likeState.liked}
            count={likeState.count}
            busy={likeState.busy}
            disabled={!likeState.canLike}
            onPress={() => likeState.toggleLike?.()}
            testID="course-preview-like-button"
          />
        ) : undefined}
      />
      <OfflineBanner visible={showOfflineBanner} />

      {showCourseSkeleton ? (
        <View style={styles.skeleton} testID="course-preview-loading">
          <Skeleton height={180} radius={RADIUS.card} />
          <Skeleton height={32} width="70%" radius={RADIUS.sm} />
          <Skeleton height={120} radius={RADIUS.card} />
        </View>
      ) : courseQuery.error ? (
        <ErrorState
          message={courseQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => void courseQuery.refetch()}
        />
      ) : !course ? (
        <EmptyState
          title="Kurs bulunamadı"
          description="Bu kurs yayından kaldırılmış veya erişime kapalı olabilir."
          icon="book-outline"
          actionLabel="Kursları Keşfet"
          onAction={() => router.push('/(tabs)/explore')}
          testID="course-preview-not-found"
        />
      ) : (
        <>
          <View style={[styles.coverWrap, { borderColor: colors.border.subtle }]}>
            <CourseCover
              aspectRatio={16 / 9}
              radius={RADIUS.card}
              icon={getSubjectVisual(course.category?.name ?? course.title).icon}
              tone={getSubjectVisual(course.category?.name ?? course.title).tone}
            />
            {course.coverUrl ? (
              <Image
                source={{ uri: courseCoverVariant(course.coverUrl, 960) ?? course.coverUrl }}
                style={styles.coverOverlay}
                resizeMode="cover"
                accessibilityLabel={course.title}
              />
            ) : null}
          </View>

          <View style={styles.titleBlock}>
            {course.category ? <Badge label={course.category.name} tone="info" /> : null}
            <Text variant="pageTitle">{course.title}</Text>
            {course.subtitle ? (
              <Text variant="body" tone="secondary">
                {course.subtitle}
              </Text>
            ) : null}
          </View>

          <View style={styles.metaRow}>
            <View style={[styles.metaPill, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
              <Icon name="speedometer-outline" size={13} tone="secondary" />
              <Text variant="metadata" tone="secondary">{DIFFICULTY_LABELS[course.difficulty]}</Text>
            </View>
            {course.estimatedMinutes ? (
              <View style={[styles.metaPill, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
                <Icon name="time-outline" size={13} tone="secondary" />
                <Text variant="metadata" tone="secondary" tabular>
                  {TR_STRINGS.learning.durationMinutes(course.estimatedMinutes)}
                </Text>
              </View>
            ) : null}
          </View>

          <Button
            testID="course-preview-cta"
            label={ctaLabel}
            size="lg"
            fullWidth
            onPress={openEnrollFlow}
          />
          {!accountId ? (
            <Text variant="bodySmall" tone="secondary">
              Önizleme herkese açıktır. Kursa katılmak ve ilerlemenizi kaydetmek için giriş yapın.
            </Text>
          ) : null}

          {previewQuery.isError ? (
            <ErrorState
              message="Örnek ders yüklenemedi."
              onRetry={() => void previewQuery.refetch()}
            />
          ) : null}

          {previewQuery.data?.available && previewQuery.data.lesson ? (
            <Card style={styles.sampleCard} testID="course-preview-player">
              <Text variant="metadata" tone="accent">Örnek Ders</Text>
              <Text variant="cardTitle">{previewQuery.data.lesson.title}</Text>
              <Text variant="caption" tone="secondary" tabular>
                {TR_STRINGS.learning.durationMinutes(previewQuery.data.lesson.estimatedMinutes)} · Önizleme
              </Text>
            </Card>
          ) : null}

          {blocks.length > 0 ? (
            <View style={styles.blocks} testID="course-preview-blocks">
              {blocks.map((block) => (
                <LessonBlockRenderer key={block.id} block={block} />
              ))}
            </View>
          ) : null}

        </>
      )}

      <GuestAuthSheet
        visible={gateVisible}
        onClose={() => setGateVisible(false)}
        pendingPath={`/course-preview/${slug}`}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  skeleton: {
    gap: SPACING.md,
  },
  coverWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: RADIUS.card,
    borderWidth: BORDER_WIDTH.hairline,
    overflow: 'hidden',
  },
  coverOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADIUS.card,
  },
  titleBlock: {
    gap: SPACING.sm,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  metaPill: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.thin,
  },
  sampleCard: {
    gap: SPACING.xs,
  },
  blocks: {
    gap: SPACING.md,
  },
});
