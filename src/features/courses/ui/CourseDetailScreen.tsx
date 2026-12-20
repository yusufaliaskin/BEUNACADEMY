import React, { useMemo, useState } from 'react';
import { Image, Pressable, Share, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useSafeBack } from '@/design-system/navigation/useSafeBack';
import type { LessonSummary, UserId } from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { useBookmarks, useSetBookmark } from '@/features/bookmarks/hooks/useBookmarks';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogCourseDetail, PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { usePublicCourse } from '@/features/courses/hooks/useCatalogBrowse';
import { useCourseDetail, useEnrollCourse } from '@/features/courses/hooks/useCatalog';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  IconButton,
  OfflineBanner,
  Progress,
  Screen,
  Segment,
  Skeleton,
  Snackbar,
  Text,
} from '@/design-system/primitives';
import { CourseDetailSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import { CourseCover, getSubjectVisual } from '@/design-system/learning';
import { courseCoverVariant } from '@/design-system/learning/courseCoverVariants';
import { CourseLikeButton } from '@/design-system/learning/CourseLikeButton';
import { useCourseLikeState } from '@/design-system/learning/CourseLikeContext';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import {
  buildBookmarkLookup,
  createUiOperationId,
  DIFFICULTY_LABELS,
  getDefaultBookmarkRepo,
  getDefaultCatalogRepo,
  isOfflineError,
} from '@/features/discovery/ui/catalogUiHelpers';
import { ModuleAccordion } from './ModuleAccordion';
import { sanitizeLessonBlocks } from '@/features/learning/domain/lessonContent';
import { LessonBlockRenderer } from '@/features/learning/ui/LessonBlockRenderer';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';
import { createSupabaseFinalPort } from '@/features/assessment/data/supabaseFinalPort';

export interface CourseDetailScreenProps {
  courseId: string;
  /** Explicit public slug route. Public mode never uses protected course services. */
  publicSlug?: boolean;
  publicCatalogRepo?: PublicCatalogRepository | null;
  catalogRepo?: SupabaseCatalogRepository;
  bookmarkRepo?: SupabaseBookmarkRepository;
  accountIdOverride?: UserId | null;
  isOffline?: boolean;
}

type DetailTab = 'about' | 'curriculum';

function CourseMetaChip({
  icon,
  label,
  tabular,
}: {
  readonly icon: React.ComponentProps<typeof Icon>['name'];
  readonly label: string;
  readonly tabular?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.metaPill,
        {
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.border.subtle,
        },
      ]}
    >
      <Icon name={icon} size={16} tone="secondary" />
      <Text variant="bodySmall" tone="secondary" tabular={tabular ?? /\d/.test(label)}>
        {label}
      </Text>
    </View>
  );
}

function CourseDetailHero({
  title,
  subtitle,
  categoryName,
  coverUrl,
}: {
  readonly title: string;
  readonly subtitle?: string | null;
  readonly categoryName?: string | null;
  readonly coverUrl?: string | null;
}) {
  const { colors } = useTheme();
  return (
    <>
      <View accessible={false} style={[styles.coverWrap, { borderColor: colors.border.subtle }]}>
        <CourseCover
          aspectRatio={16 / 9}
          radius={RADIUS.card}
          icon={getSubjectVisual(categoryName ?? title).icon}
          tone={getSubjectVisual(categoryName ?? title).tone}
        />
        {coverUrl ? (
          <Image
            source={{ uri: courseCoverVariant(coverUrl, 960) ?? coverUrl }}
            style={styles.coverOverlay}
            resizeMode="cover"
            accessibilityLabel={title}
          />
        ) : null}
      </View>

      <View style={styles.titleBlock}>
        {categoryName ? <Badge label={categoryName} tone="info" /> : null}
        <Text variant="pageTitle">{title}</Text>
        {subtitle ? (
          <Text variant="body" tone="secondary">{subtitle}</Text>
        ) : null}
      </View>
    </>
  );
}

function AuthenticatedCourseDetailScreen({
  courseId,
  catalogRepo,
  bookmarkRepo,
  accountIdOverride,
  isOffline = false,
}: CourseDetailScreenProps) {
  const router = useRouter();
  const goBack = useSafeBack();
  const { colors } = useTheme();
  const { isMediumOrLarger } = useWindowSizeClass();
  const { session } = useAuthGate();
  const { accountId, canAccessPersonalData, isOfflineCached } = usePersonalAccountScope(accountIdOverride);

  const appServices = useOptionalAppServices();
  const resolvedCatalogRepo = useMemo(
    () => catalogRepo ?? appServices?.catalog ?? getDefaultCatalogRepo(),
    [catalogRepo, appServices],
  );
  const resolvedBookmarkRepo = useMemo(
    () => bookmarkRepo ?? appServices?.bookmarks ?? getDefaultBookmarkRepo(),
    [bookmarkRepo, appServices],
  );

  const detailQuery = useCourseDetail(resolvedCatalogRepo, accountId, courseId);
  const enrollMutation = useEnrollCourse(resolvedCatalogRepo, accountId);
  const bookmarksQuery = useBookmarks(resolvedBookmarkRepo, canAccessPersonalData ? accountId : null);
  const setBookmarkMutation = useSetBookmark(resolvedBookmarkRepo, canAccessPersonalData ? accountId : null);
  const finalPort = appServices?.assessmentExtras && canAccessPersonalData && accountId
    ? createSupabaseFinalPort({ extras: appServices.assessmentExtras, courseId, accountId })
    : null;
  const courseFinalQuery = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'course-final', courseId],
    enabled: Boolean(canAccessPersonalData && accountId && finalPort && courseId && detailQuery.data?.enrollment),
    retry: false,
    queryFn: async () => {
      const result = await finalPort!.getCourseFinal(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const [activeTab, setActiveTab] = useState<DetailTab>('about');
  const [toggledModuleIds, setToggledModuleIds] = useState<ReadonlySet<string>>(new Set());
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [snackbarTone, setSnackbarTone] = useState<'neutral' | 'success' | 'danger'>('neutral');

  const bookmarkLookup = useMemo(
    () => buildBookmarkLookup(bookmarksQuery.data),
    [bookmarksQuery.data],
  );

  const detail = detailQuery.data;
  const showDetailSkeleton = useDelayedLoading(detailQuery.isLoading);
  const online = useOnlineStatus();
  const likeState = useCourseLikeState(courseId);
  const isBookmarked = detail
    ? bookmarkLookup.has(detail.course.id) || (bookmarksQuery.data === undefined && detail.bookmarked)
    : false;

  const showOfflineBanner = !online
    ? Boolean(detail)
    : isOffline || Boolean(session?.isOfflineCached || isOfflineCached) || isOfflineError(detailQuery.error);

  const firstLessonId = useMemo(() => {
    if (!detail) return null;
    for (const mod of detail.modules) {
      const first = mod.lessons[0];
      if (first) {
        return first.id;
      }
    }
    return null;
  }, [detail]);

  const handleToggleModule = (moduleId: string) => {
    setToggledModuleIds((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) {
        next.delete(moduleId);
      } else {
        next.add(moduleId);
      }
      return next;
    });
  };

  const handleShare = async () => {
    if (!detail) return;
    try {
      await Share.share({
        title: detail.course.title,
        message: `${detail.course.title} — Beün Academy`,
      });
    } catch {
      setSnackbarTone('danger');
      setSnackbarMessage('Paylaşım başlatılamadı.');
    }
  };

  const handleBookmarkPress = () => {
    if (!detail) return;
    const existing = bookmarkLookup.get(detail.course.id);
    setBookmarkMutation.mutate(
      {
        itemType: 'course',
        itemId: detail.course.id,
        desiredState: !isBookmarked,
        expectedRevision: existing?.revision ?? 0,
        operationId: createUiOperationId('course-bookmark'),
      },
      {
        onError: (err) => {
          setSnackbarTone('danger');
          setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
        },
      },
    );
  };

  const handlePrimaryCta = () => {
    if (!detail) return;
    if (!detail.enrollment) {
      enrollMutation.mutate(
        {
          courseId: detail.course.id,
          operationId: createUiOperationId('enroll'),
        },
        {
          onSuccess: () => {
            setSnackbarTone('success');
            setSnackbarMessage('Kursa kaydınız tamamlandı.');
          },
          onError: (err) => {
            setSnackbarTone('danger');
            setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
          },
        },
      );
      return;
    }

    const targetLessonId = detail.progress?.lastLessonId ?? firstLessonId;
    if (targetLessonId) {
      router.push({ pathname: '/lesson/[id]', params: { id: targetLessonId, courseId: detail.course.id } });
    }
  };

  const handleLessonPress = (lesson: LessonSummary) => {
    router.push({ pathname: '/lesson/[id]', params: { id: lesson.id, courseId: detail?.course.id ?? courseId } });
  };

  const primaryCtaLabel = !detail?.enrollment
    ? 'Kursa Başla'
    : !detail.progress?.lastLessonId && !firstLessonId
      ? 'Ders bulunmuyor'
      : detail.progress?.completedAt
      ? 'Kursu Tekrar İncele'
      : detail.progress?.lastLessonId
        ? (detail.progress.percent > 0 ? 'Devam Et' : 'İlk Derse Başla')
        : 'İlk Derse Başla';

  return (
    <Screen scroll maxWidth="reading" testID="course-detail-screen">
      <Header
        title="Kurs Detayı"
        showBack
        onBack={goBack}
        rightSlot={
          detail ? (
            <>
              <IconButton
                name="share-outline"
                variant="surface"
                accessibilityLabel="Paylaş"
                onPress={() => {
                  void handleShare();
                }}
                testID="course-share-button"
              />
              <IconButton
                name={isBookmarked ? 'bookmark' : 'bookmark-outline'}
                variant="surface"
                selected={isBookmarked}
                accessibilityLabel={
                  isBookmarked
                    ? TR_STRINGS.common.bookmarkRemove
                    : TR_STRINGS.common.bookmarkAdd
                }
                onPress={handleBookmarkPress}
                testID="course-bookmark-button"
              />
            </>
          ) : null
        }
      />

      <OfflineBanner visible={showOfflineBanner} testID="course-offline-banner" />


      {!online && !detail ? (
        <ErrorState
          message="İnternet bağlantısı yok. Bağlantı kurulduğunda kurs yeniden yüklenecek."
          onRetry={() => {
            void detailQuery.refetch();
          }}
          testID="course-offline-state"
        />
      ) : showDetailSkeleton && !detail ? (
        <CourseDetailSkeleton />
      ) : detailQuery.error ? (
        <ErrorState
          message={detailQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => {
            void detailQuery.refetch();
          }}
          testID="course-error-state"
        />
      ) : !detail ? (
        <EmptyState
          title="Kurs bulunamadı"
          description="Bu kurs yayından kaldırılmış veya erişime kapalı olabilir."
          icon="book-outline"
          actionLabel={TR_STRINGS.learning.exploreCourses}
          onAction={() => router.push('/(tabs)/explore')}
          testID="course-empty-state"
        />
      ) : (
        <>
          <CourseDetailHero
            title={detail.course.title}
            subtitle={detail.course.subtitle}
            categoryName={detail.course.category?.name}
            coverUrl={detail.course.coverUrl}
          />

          <View style={styles.metaBar}>
            <View style={styles.metaChips}>
              <CourseMetaChip
                icon="speedometer-outline"
                label={DIFFICULTY_LABELS[detail.course.difficulty]}
              />
              {typeof detail.course.lessonCount === 'number' && detail.course.lessonCount > 0 ? (
                <CourseMetaChip
                  icon="book-outline"
                  label={TR_STRINGS.learning.lessonsCount(detail.course.lessonCount)}
                />
              ) : null}
              {typeof detail.course.estimatedMinutes === 'number' &&
              detail.course.estimatedMinutes > 0 ? (
                <CourseMetaChip
                  icon="time-outline"
                  label={TR_STRINGS.learning.durationMinutes(detail.course.estimatedMinutes)}
                />
              ) : null}
            </View>
            <CourseLikeButton
              liked={likeState.liked}
              count={likeState.count}
              busy={likeState.busy}
              disabled={!likeState.canLike}
              onPress={() => likeState.toggleLike?.()}
              testID="course-like-button"
            />
          </View>

          {detail.instructorName ? (
            <View style={styles.instructorCard} testID="course-instructor-card">
              <Text variant="caption" tone="secondary">
                Eğitmen
              </Text>
              <Text variant="cardTitle">{detail.instructorName}</Text>
              {detail.instructorTitle ? (
                <Text variant="bodySmall" tone="secondary">
                  {detail.instructorTitle}
                </Text>
              ) : null}
            </View>
          ) : null}

          {detail.enrollment && detail.progress ? (
            <Card style={styles.progressCard}>
              <Progress value={detail.progress.percent} showPercent label="İlerleme" />
              {detail.progress.totalLessons > 0 ? (
                <Text variant="metadata" tone="secondary" tabular>
                  {detail.progress.completedLessons}/{detail.progress.totalLessons} ders tamamlandı
                </Text>
              ) : null}
            </Card>
          ) : null}

          {detail.enrollment?.completedAt ? (
            <Button
              label="Kurs Tamamlandı — Özeti Gör"
              variant="secondary"
              fullWidth
              leadingIcon="trophy-outline"
              onPress={() => router.push(`/course/${detail.course.id}/completed` as never)}
              testID="course-completion-button"
            />
          ) : null}

          {isMediumOrLarger ? (
            <View>
              <Button
                label={primaryCtaLabel}
                onPress={handlePrimaryCta}
                loading={enrollMutation.isPending}
                disabled={Boolean(detail.enrollment && !detail.progress?.lastLessonId && !firstLessonId)}
                fullWidth
                size="lg"
                testID="course-primary-cta"
              />

              <Segment
                options={[
                  { value: 'about', label: 'Hakkında' },
                  { value: 'curriculum', label: 'Müfredat' },
                ]}
                value={activeTab}
                onChange={setActiveTab}
                testID="course-detail-segment"
              />

              <View style={styles.tabletTwoPane}>
                <View style={styles.tabletLeftPane}>
                  {detail.course.description ? (
                    <Card style={styles.sectionCard}>
                      <Text variant="sectionTitle">Açıklama</Text>
                      <Text variant="body" tone="secondary">
                        {detail.course.description}
                      </Text>
                    </Card>
                  ) : null}

                  {detail.outcomes.length > 0 ? (
                    <Card style={styles.sectionCard}>
                      <Text variant="sectionTitle">Kazanımlar</Text>
                      <View style={styles.bulletList}>
                        {detail.outcomes.map((item) => (
                          <View key={item} style={styles.bulletRow}>
                            <Icon name="checkmark-circle-outline" size={18} tone="success" />
                            <Text variant="body" tone="secondary" style={styles.bulletText}>
                              {item}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </Card>
                  ) : null}

                  {detail.prerequisites.length > 0 ? (
                    <Card style={styles.sectionCard}>
                      <Text variant="sectionTitle">Ön Koşullar</Text>
                      <View style={styles.bulletList}>
                        {detail.prerequisites.map((item) => (
                          <View key={item} style={styles.bulletRow}>
                            <Icon name="arrow-forward-circle-outline" size={18} color={colors.brand.primary} />
                            <Text variant="body" tone="secondary" style={styles.bulletText}>
                              {item}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </Card>
                  ) : null}

                  {detail.targetAudience ? (
                    <Card style={styles.sectionCard}>
                      <Text variant="sectionTitle">Hedef Kitle</Text>
                      <Text variant="body" tone="secondary">
                        {detail.targetAudience}
                      </Text>
                    </Card>
                  ) : null}
                </View>

                <View style={styles.tabletRightPane}>
                  {detail.modules.length === 0 ? (
                    <EmptyState
                      title="Müfredat henüz eklenmedi"
                      icon="list-outline"
                      testID="course-empty-curriculum"
                    />
                  ) : (
                    <>
                      {detail.modules.map((mod, idx) => (
                        <ModuleAccordion
                          key={mod.id}
                          index={idx + 1}
                          module={mod}
                          expanded={idx === 0 ? !toggledModuleIds.has(mod.id) : toggledModuleIds.has(mod.id)}
                          onToggle={() => handleToggleModule(mod.id)}
                          isEnrolled={Boolean(detail.enrollment)}
                          completedLessonIds={detail.completedLessonIds}
                          activeLessonId={detail.progress?.lastLessonId}
                          onLessonPress={handleLessonPress}
                          testID={`course-module-${mod.id}`}
                        />
                      ))}
                      <Button
                        label="Tam Müfredatı Gör"
                        variant="secondary"
                        fullWidth
                        onPress={() => router.push(`/course/${detail.course.id}/curriculum`)}
                        testID="course-view-curriculum-button"
                      />
                      <Button
                        label="Mini Projeler"
                        variant="secondary"
                        fullWidth
                        leadingIcon="hammer-outline"
                        onPress={() => router.push(`/course/${detail.course.id}/projects`)}
                        testID="course-view-projects-button"
                      />
                      {courseFinalQuery.data ? (
                        <Button
                          label="Final Değerlendirmesi"
                          variant="secondary"
                          fullWidth
                          leadingIcon="trophy-outline"
                          onPress={() => router.push(`/final/${detail.course.id}` as never)}
                          testID="course-view-final-button"
                        />
                      ) : null}
                    </>
                  )}
                </View>
              </View>
            </View>
          ) : (
            <>
              <Button
                label={primaryCtaLabel}
                onPress={handlePrimaryCta}
                loading={enrollMutation.isPending}
                disabled={Boolean(detail.enrollment && !detail.progress?.lastLessonId && !firstLessonId)}
                fullWidth
                size="lg"
                testID="course-primary-cta"
              />

              <Segment
                options={[
                  { value: 'about', label: 'Hakkında' },
                  { value: 'curriculum', label: 'Müfredat' },
                ]}
                value={activeTab}
                onChange={setActiveTab}
                testID="course-detail-segment"
              />

              {activeTab === 'about' ? (
                <View style={styles.tabContent}>
                  {detail.course.description ? (
                    <Card style={styles.sectionCard}>
                      <Text variant="sectionTitle">Açıklama</Text>
                      <Text variant="body" tone="secondary">
                        {detail.course.description}
                      </Text>
                    </Card>
                  ) : null}

                  {detail.outcomes.length > 0 ? (
                    <Card style={styles.sectionCard}>
                      <Text variant="sectionTitle">Kazanımlar</Text>
                      <View style={styles.bulletList}>
                        {detail.outcomes.map((item) => (
                          <View key={item} style={styles.bulletRow}>
                            <Icon name="checkmark-circle-outline" size={18} tone="success" />
                            <Text variant="body" tone="secondary" style={styles.bulletText}>
                              {item}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </Card>
                  ) : null}

                  {detail.prerequisites.length > 0 ? (
                    <Card style={styles.sectionCard}>
                      <Text variant="sectionTitle">Ön Koşullar</Text>
                      <View style={styles.bulletList}>
                        {detail.prerequisites.map((item) => (
                          <View key={item} style={styles.bulletRow}>
                            <Icon name="arrow-forward-circle-outline" size={18} color={colors.brand.primary} />
                            <Text variant="body" tone="secondary" style={styles.bulletText}>
                              {item}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </Card>
                  ) : null}

                  {detail.targetAudience ? (
                    <Card style={styles.sectionCard}>
                      <Text variant="sectionTitle">Hedef Kitle</Text>
                      <Text variant="body" tone="secondary">
                        {detail.targetAudience}
                      </Text>
                    </Card>
                  ) : null}
                </View>
              ) : (
                <View style={styles.tabContent}>
                  {detail.modules.length === 0 ? (
                    <EmptyState
                      title="Müfredat henüz eklenmedi"
                      icon="list-outline"
                      testID="course-empty-curriculum"
                    />
                  ) : (
                    <>
                      {detail.modules.map((mod, idx) => (
                        <ModuleAccordion
                          key={mod.id}
                          index={idx + 1}
                          module={mod}
                          expanded={idx === 0 ? !toggledModuleIds.has(mod.id) : toggledModuleIds.has(mod.id)}
                          onToggle={() => handleToggleModule(mod.id)}
                          isEnrolled={Boolean(detail.enrollment)}
                          completedLessonIds={detail.completedLessonIds}
                          activeLessonId={detail.progress?.lastLessonId}
                          onLessonPress={handleLessonPress}
                          testID={`course-module-${mod.id}`}
                        />
                      ))}
                      <Button
                        label="Tam Müfredatı Gör"
                        variant="secondary"
                        fullWidth
                        onPress={() => router.push(`/course/${detail.course.id}/curriculum`)}
                        testID="course-view-curriculum-button"
                      />
                      <Button
                        label="Mini Projeler"
                        variant="secondary"
                        fullWidth
                        leadingIcon="hammer-outline"
                        onPress={() => router.push(`/course/${detail.course.id}/projects`)}
                        testID="course-view-projects-button"
                      />
                      {courseFinalQuery.data ? (
                        <Button
                          label="Final Değerlendirmesi"
                          variant="secondary"
                          fullWidth
                          leadingIcon="trophy-outline"
                          onPress={() => router.push(`/final/${detail.course.id}` as never)}
                          testID="course-view-final-button"
                        />
                      ) : null}
                    </>
                  )}
                </View>
              )}
            </>
          )}
        </>
      )}

      <Snackbar
        visible={Boolean(snackbarMessage)}
        message={snackbarMessage ?? ''}
        tone={snackbarTone}
        actionLabel={TR_STRINGS.common.close}
        onAction={() => setSnackbarMessage(null)}
        testID="course-snackbar"
      />
    </Screen>
  );
}

function PublicCourseDetailScreen({
  slug,
  repo,
  detailProps,
}: {
  slug: string;
  repo: PublicCatalogRepository | null;
  detailProps: CourseDetailScreenProps;
}) {
  const router = useRouter();
  const goBack = useSafeBack();
  const detailQuery = usePublicCourse(repo, slug);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [gateVisible, setGateVisible] = useState(false);
  const previewQuery = useQuery({
    queryKey: ['catalog-browse', 'public', 'preview', slug],
    enabled: previewOpen && Boolean(repo?.getPreview),
    queryFn: async () => {
      const result = await repo!.getPreview!(slug);
      if (!result.ok) throw result.error;
      return result.data;
    },
    retry: false,
  });
  const detail = detailQuery.data;
  const showPublicDetailSkeleton = useDelayedLoading(detailQuery.isLoading);
  const { accountId, canAccessPersonalData } = usePersonalAccountScope(detailProps.accountIdOverride);
  const publicLikeState = useCourseLikeState(detail?.id ?? '');

  if (canAccessPersonalData && accountId && detail) {
    return <AuthenticatedCourseDetailScreen {...detailProps} courseId={detail.id} />;
  }

  return (
    <Screen scroll maxWidth="reading" testID="course-detail-screen">
      <Header
        title="Kurs Detayı"
        showBack
        onBack={goBack}
        rightSlot={detail ? (
          <CourseLikeButton
            liked={publicLikeState.liked}
            count={publicLikeState.count}
            busy={publicLikeState.busy}
            disabled={!publicLikeState.canLike}
            onPress={() => publicLikeState.toggleLike?.()}
            testID="public-course-like-button"
          />
        ) : undefined}
      />
      {showPublicDetailSkeleton && !detail ? (
        <CourseDetailSkeleton />
      ) : (detailQuery.error as { code?: string } | null | undefined)?.code === 'NOT_FOUND' ? (
        <EmptyState
          title="Kurs bulunamadı"
          description="Bu kurs yayından kaldırılmış veya erişime kapalı olabilir."
          icon="book-outline"
          actionLabel={TR_STRINGS.learning.exploreCourses}
          onAction={() => router.push('/(tabs)/explore')}
          testID="course-not-found-state"
        />
      ) : detailQuery.error ? (
        <ErrorState
          message={detailQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => { void detailQuery.refetch(); }}
          testID="course-error-state"
        />
      ) : !detail ? (
        <EmptyState
          title="Kurs bulunamadı"
          description="Bu kurs yayından kaldırılmış veya erişime kapalı olabilir."
          icon="book-outline"
          actionLabel={TR_STRINGS.learning.exploreCourses}
          onAction={() => router.push('/(tabs)/explore')}
          testID="course-empty-state"
        />
      ) : previewOpen ? (
        <View style={styles.tabContent} testID="course-preview">
          <Button label="Kursa dön" variant="secondary" onPress={() => setPreviewOpen(false)} />
          {previewQuery.isLoading ? <Skeleton height={140} /> : previewQuery.isError ? (
            <ErrorState message="Önizleme yüklenemedi." onRetry={() => void previewQuery.refetch()} />
          ) : !previewQuery.data?.available || !previewQuery.data.lesson ? (
            <EmptyState title="Bu kurs için önizleme bulunmuyor" icon="book-outline" />
          ) : (
            <>
              <Text variant="pageTitle">{previewQuery.data.lesson.title}</Text>
              <Text variant="caption" tone="secondary">Ders önizlemesi</Text>
              {sanitizeLessonBlocks(previewQuery.data.blocks.map((block) => ({ ...block, lessonId: previewQuery.data!.lesson!.id }))).map((block) => (
                <LessonBlockRenderer key={block.id} block={block} />
              ))}
            </>
          )}
        </View>
      ) : (
        <PublicCourseMetadata
          detail={detail}
          onPreview={repo?.getPreview ? () => setPreviewOpen(true) : undefined}
          
          onOpenCurriculum={() => router.push(`/course/${detail.id}/curriculum`)}
          primaryLabel="Giriş Yap"
          onSignIn={() => setGateVisible(true)}
          onExplore={() => router.push('/(tabs)/explore')}
        />
      )}

      <GuestAuthSheet
        visible={gateVisible}
        onClose={() => setGateVisible(false)}
        title="Kursa katılmak için giriş yapın"
        message="Kurs açıklaması ve müfredat herkese açıktır. Ders içeriklerine erişmek ve ilerlemenizi kaydetmek için giriş yapın."
        pendingPath={`/course/${slug}`}
        testID="course-auth-sheet"
      />
    </Screen>
  );
}

function PublicCourseMetadata({
  detail,
  onSignIn,
  onExplore,
  onPreview,
  onOpenCurriculum,
  primaryLabel = 'Giriş Yap',
  primaryLoading = false,
  primaryDisabled = false,
}: {
  detail: PublicCatalogCourseDetail;
  onSignIn: () => void;
  onExplore: () => void;
  onPreview?: () => void;
  onOpenCurriculum?: () => void;
  primaryLabel?: string;
  primaryLoading?: boolean;
  primaryDisabled?: boolean;
}) {
  const [activeTab, setActiveTab] = useState<DetailTab>('about');
  const { colors } = useTheme();
  const totalLessons = useMemo(
    () => detail.modules.reduce((count, module) => count + module.lessons.length, 0),
    [detail.modules],
  );
  return (
    <>
      <CourseDetailHero
        title={detail.title}
        subtitle={detail.subtitle}
        categoryName={detail.category?.name}
        coverUrl={detail.coverUrl}
      />
      <View style={styles.metaChips}>
        <CourseMetaChip
          icon="speedometer-outline"
          label={DIFFICULTY_LABELS[detail.difficulty]}
        />
        {totalLessons > 0 ? (
          <CourseMetaChip
            icon="book-outline"
            label={TR_STRINGS.learning.lessonsCount(totalLessons)}
          />
        ) : null}
        {typeof detail.estimatedMinutes === 'number' && detail.estimatedMinutes > 0 ? (
          <CourseMetaChip
            icon="time-outline"
            label={TR_STRINGS.learning.durationMinutes(detail.estimatedMinutes)}
          />
        ) : null}
      </View>
      <Button label={primaryLabel} onPress={onSignIn} loading={primaryLoading} disabled={primaryDisabled} fullWidth size="lg" testID="course-primary-cta" />
      {onPreview ? <Button label="Dersi önizle" variant="secondary" onPress={onPreview} fullWidth /> : null}
      {primaryLabel === 'Giriş Yap' ? (
        <Text variant="caption" tone="secondary">
          Kursun açıklaması ve müfredat başlıkları herkese açıktır. Ders içeriğine erişmek için hesabınızla giriş yapın.
        </Text>
      ) : null}
      <Segment
        options={[{ value: 'about', label: 'Hakkında' }, { value: 'curriculum', label: 'Müfredat' }]}
        value={activeTab}
        onChange={setActiveTab}
        testID="course-detail-segment"
      />
      {activeTab === 'about' ? (
        detail.description ? (
          <Card style={styles.sectionCard}>
            <Text variant="sectionTitle">Açıklama</Text>
            <Text variant="body" tone="secondary">{detail.description}</Text>
          </Card>
        ) : <EmptyState title="Kurs açıklaması bulunmuyor" icon="information-circle-outline" />
      ) : detail.modules.length === 0 ? (
        <EmptyState title="Müfredat henüz eklenmedi" icon="list-outline" testID="course-empty-curriculum" />
      ) : (
        <View style={styles.publicCurriculum} testID="course-public-curriculum">
          {detail.modules.map((module, index) => (
            <View key={module.id} style={styles.publicModule}>
              <View
                style={[
                  styles.publicModuleHeader,
                  {
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.border.subtle,
                  },
                ]}
                testID="course-public-module-header"
              >
                <Text variant="metadata" tone="secondary" tabular>MODÜL {index + 1}</Text>
                <Text variant="cardTitle">{module.title}</Text>
                {module.description ? (
                  <Text variant="bodySmall" tone="secondary">{module.description}</Text>
                ) : null}
              </View>
              <View
                style={styles.publicLessonList}
                testID="course-public-lesson-list"
              >
                {module.lessons.map((lesson, lessonIndex) => (
                  <Pressable
                    key={lesson.id}
                    testID="course-public-lesson-header"
                    accessibilityRole="button"
                    accessibilityLabel={`${index + 1}.${lessonIndex + 1} ${lesson.title}`}
                    accessibilityState={{ disabled: true }}
                    disabled
                    style={[
                      styles.publicLessonRow,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border.subtle,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.publicLessonIcon,
                        { backgroundColor: colors.surfaceMuted },
                      ]}
                    >
                      <Icon name="lock-closed-outline" size={14} tone="muted" />
                    </View>
                    <View style={styles.publicLessonBody}>
                      <Text variant="metadata" tone="secondary" tabular>
                        {index + 1}.{lessonIndex + 1}
                      </Text>
                      <Text variant="body" tone="secondary" numberOfLines={2}>
                        {lesson.title}
                      </Text>
                    </View>
                    <Text variant="caption" tone="muted">Kayıt gerekli</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </View>
      )}
      {onOpenCurriculum ? (
        <Button
          label="Tam müfredatı gör"
          variant="secondary"
          fullWidth
          onPress={onOpenCurriculum}
          testID="course-open-full-curriculum"
        />
      ) : null}
      <Button label="Eğitimleri keşfet" variant="secondary" fullWidth onPress={onExplore} />
    </>
  );
}

/** Routes public slugs through the header-only catalog; legacy IDs retain their authenticated screen. */
export function CourseDetailScreen(props: CourseDetailScreenProps) {
  const appServices = useOptionalAppServices();
  const isPublicSlug = props.publicSlug ?? !/^course-[a-z0-9-]+$/i.test(props.courseId);
  if (isPublicSlug) {
    return <PublicCourseDetailScreen slug={props.courseId} repo={props.publicCatalogRepo ?? appServices?.publicCatalog ?? null} detailProps={props} />;
  }
  return <AuthenticatedCourseDetailScreen {...props} />;
}

const styles = StyleSheet.create({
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
  metaBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  metaChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
    flexShrink: 1,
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
  instructorCard: {
    gap: SPACING.xs,
  },
  progressCard: {
    gap: SPACING.sm,
  },
  sectionCard: {
    gap: SPACING.sm,
  },
  tabContent: {
    gap: SPACING.md,
  },
  bulletList: {
    gap: SPACING.sm,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  bulletText: {
    flex: 1,
    minWidth: 0,
  },
  tabletTwoPane: {
    flexDirection: 'row',
    gap: SPACING.xl,
    alignItems: 'flex-start',
  },
  tabletLeftPane: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.md,
  },
  tabletRightPane: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.md,
  },
  publicCurriculum: {
    gap: SPACING.lg,
  },
  publicModule: {
    gap: SPACING.sm,
  },
  publicModuleHeader: {
    borderRadius: RADIUS.row,
    borderWidth: BORDER_WIDTH.hairline,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  publicLessonList: {
    gap: SPACING.sm,
  },
  publicLessonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 56,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.row,
    borderWidth: BORDER_WIDTH.thin,
  },
  publicLessonIcon: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  publicLessonBody: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
});
