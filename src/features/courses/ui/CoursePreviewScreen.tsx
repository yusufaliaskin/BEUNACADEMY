import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AppError } from '@/contracts/errors';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { usePublicCourse } from '@/features/courses/hooks/useCatalogBrowse';
import { SharedPublicCatalogRepository } from '@/features/courses/data/sharedPublicCatalogRepository';
import { sanitizeLessonBlocks } from '@/features/learning/domain/lessonContent';
import { LessonBlockRenderer } from '@/features/learning/ui/LessonBlockRenderer';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { TR_STRINGS } from '@/localization';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Header,
  OfflineBanner,
  Screen,
  Skeleton,
  Snackbar,
  Text,
} from '@/design-system/primitives';
import { CourseCover, getSubjectVisual } from '@/design-system/learning';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { DIFFICULTY_LABELS } from '@/features/discovery/ui/catalogUiHelpers';

function errorSafeMessage(error: Error | null): string | undefined {
  return error instanceof AppError ? error.safeMessage : undefined;
}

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
  const { session } = useAuthGate();
  const services = useOptionalAppServices();
  const repo: PublicCatalogRepository = previewRepo ?? services?.publicCatalog ?? new SharedPublicCatalogRepository();
  const accountId = session?.user.id ?? null;

  const [gateVisible, setGateVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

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

  const blocks = useMemo(() => {
    const data = previewQuery.data;
    if (!data?.available || !data.lesson) return [];
    return sanitizeLessonBlocks(
      data.blocks.map((block) => ({ ...block, lessonId: data.lesson!.id })),
    );
  }, [previewQuery.data]);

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
      <Header title="Kurs Önizlemesi" showBack onBack={() => router.back()} />
      <OfflineBanner visible={showOfflineBanner} />

      {courseQuery.isLoading ? (
        <View style={styles.skeleton} testID="course-preview-loading">
          <Skeleton height={180} />
          <Skeleton height={32} width="70%" />
          <Skeleton height={120} />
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
          <View style={styles.coverWrap}>
            {course.coverUrl ? (
              <Image
                source={{ uri: course.coverUrl }}
                style={styles.cover}
                resizeMode="cover"
                accessibilityLabel={course.title}
              />
            ) : (
              <CourseCover aspectRatio={16 / 9} radius={RADIUS.card} icon={getSubjectVisual(course.category?.name ?? course.title).icon} tone={getSubjectVisual(course.category?.name ?? course.title).tone} />
            )}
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
            <Badge label={DIFFICULTY_LABELS[course.difficulty]} tone="neutral" />
            {course.estimatedMinutes ? (
              <Badge label={TR_STRINGS.learning.durationMinutes(course.estimatedMinutes)} tone="neutral" />
            ) : null}
          </View>

          <Button
            testID="course-preview-cta"
            label="Kursa Katıl"
            size="lg"
            fullWidth
            onPress={openEnrollFlow}
          />
          {!accountId ? (
            <Text variant="caption" tone="secondary">
              Önizleme herkese açıktır. Kursa katılmak ve ilerlemenizi kaydetmek için giriş yapın.
            </Text>
          ) : null}

          <Card testID="course-preview-player">
            <Text variant="sectionTitle">Örnek Ders</Text>
            {previewQuery.isLoading ? (
              <Skeleton height={140} />
            ) : previewQuery.isError ? (
              <ErrorState
                message={errorSafeMessage(previewQuery.error) ?? 'Önizleme yüklenemedi.'}
                onRetry={() => void previewQuery.refetch()}
              />
            ) : !previewQuery.data?.available || !previewQuery.data.lesson ? (
              <EmptyState title="Bu kurs için önizleme bulunmuyor" icon="book-outline" />
            ) : (
              <>
                <Text variant="cardTitle">{previewQuery.data.lesson.title}</Text>
                <Text variant="caption" tone="secondary">
                  {TR_STRINGS.learning.durationMinutes(previewQuery.data.lesson.estimatedMinutes)} · Önizleme
                </Text>
              </>
            )}
          </Card>

          {blocks.length > 0 ? (
            <View style={styles.blocks} testID="course-preview-blocks">
              {blocks.map((block) => (
                <LessonBlockRenderer key={block.id} block={block} />
              ))}
            </View>
          ) : null}

          <Button
            label="Kursa Katıl"
            size="lg"
            fullWidth
            onPress={openEnrollFlow}
          />
        </>
      )}

      <GuestAuthSheet
        visible={gateVisible}
        onClose={() => setGateVisible(false)}
        pendingPath={`/course-preview/${slug}`}
      />
      <Snackbar
        visible={Boolean(snackbarMessage)}
        message={snackbarMessage ?? ''}
        tone="danger"
        actionLabel={TR_STRINGS.common.close}
        onAction={() => setSnackbarMessage(null)}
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
    overflow: 'hidden',
  },
  cover: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: RADIUS.card,
  },
  titleBlock: {
    gap: SPACING.sm,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  blocks: {
    gap: SPACING.md,
  },
});