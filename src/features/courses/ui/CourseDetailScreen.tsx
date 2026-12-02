import React, { useMemo, useState } from 'react';
import { Image, Pressable, Share, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LessonSummary, UserId } from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { useBookmarks, useSetBookmark } from '@/features/bookmarks/hooks/useBookmarks';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogCourseDetail, PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { AppError } from '@/contracts/errors';
import type { Result } from '@/contracts/errors';
import { usePublicCourse } from '@/features/courses/hooks/useCatalogBrowse';
import { useCourseDetail, useEnrollCourse } from '@/features/courses/hooks/useCatalog';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { rememberPendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { TR_STRINGS } from '@/localization';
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
import { CourseCover, getSubjectVisual } from '@/design-system/learning';
import { RADIUS, SPACING } from '@/design-system/tokens';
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
import type { LocalLearningHttpPort } from '@/features/learning/data/localLearningHttpRepository';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';

export interface CourseDetailScreenProps {
  courseId: string;
  /** Explicit public slug route. Public mode never uses protected course services. */
  publicSlug?: boolean;
  publicCatalogRepo?: PublicCatalogRepository | null;
  catalogRepo?: SupabaseCatalogRepository;
  bookmarkRepo?: SupabaseBookmarkRepository;
  accountIdOverride?: UserId | null;
  isOffline?: boolean;
  pendingSyncCount?: number;
  localLearning?: LocalLearningHttpPort | null;
}

type DetailTab = 'about' | 'curriculum';

function AuthenticatedCourseDetailScreen({
  courseId,
  catalogRepo,
  bookmarkRepo,
  accountIdOverride,
  isOffline = false,
  pendingSyncCount = 0,
}: CourseDetailScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);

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
  const bookmarksQuery = useBookmarks(resolvedBookmarkRepo, accountId);
  const setBookmarkMutation = useSetBookmark(resolvedBookmarkRepo, accountId);
  const finalPort = appServices?.localAssessment ?? null;
  const courseFinalQuery = useQuery({
    queryKey: ['account', accountId, 'course-final', courseId],
    enabled: Boolean(accountId && finalPort && courseId && detailQuery.data?.enrollment),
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
  const isBookmarked = detail
    ? bookmarkLookup.has(detail.course.id) || (bookmarksQuery.data === undefined && detail.bookmarked)
    : false;

  const showOfflineBanner =
    isOffline || Boolean(session?.isOfflineCached) || isOfflineError(detailQuery.error);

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
    ? 'Kursa Kaydol'
    : detail.progress?.lastLessonId
      ? TR_STRINGS.learning.resume
      : TR_STRINGS.learning.start;

  return (
    <Screen scroll maxWidth="reading" testID="course-detail-screen">
      <Header
        title="Kurs Detayı"
        showBack
        onBack={() => router.back()}
        rightSlot={
          detail ? (
            <>
              <IconButton
                name="share-outline"
                accessibilityLabel="Paylaş"
                onPress={() => {
                  void handleShare();
                }}
                testID="course-share-button"
              />
              <IconButton
                name={isBookmarked ? 'bookmark' : 'bookmark-outline'}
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

      {pendingSyncCount > 0 || enrollMutation.isPending ? (
        <Badge
          label={TR_STRINGS.common.storedSyncPending}
          tone="warning"
          icon="time-outline"
          testID="course-pending-badge"
        />
      ) : null}

      {detailQuery.isLoading ? (
        <View style={styles.skeletonBlock} testID="course-loading-skeleton">
          <Skeleton height={190} />
          <Skeleton height={32} width="80%" />
          <Skeleton height={52} />
          <Skeleton height={140} />
        </View>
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
          description="Aradığınız kurs kaldırılmış veya erişime kapalı olabilir."
          icon="book-outline"
          actionLabel={TR_STRINGS.learning.exploreCourses}
          onAction={() => router.push('/(tabs)/explore')}
          testID="course-empty-state"
        />
      ) : (
        <>
          <View style={styles.coverWrap}>
            {detail.course.coverUrl ? (
              <Image
                source={{ uri: detail.course.coverUrl }}
                style={styles.coverImage}
                resizeMode="cover"
                accessibilityLabel={detail.course.title}
              />
            ) : (
              <CourseCover aspectRatio={16 / 9} radius={RADIUS.card} icon={getSubjectVisual(detail.course.category?.name ?? detail.course.title).icon} tone={getSubjectVisual(detail.course.category?.name ?? detail.course.title).tone} />
            )}
          </View>

          <View style={styles.titleBlock}>
            {detail.course.category?.name ? (
              <Badge label={detail.course.category.name} tone="info" />
            ) : null}
            <Text variant="pageTitle">{detail.course.title}</Text>
            {detail.course.subtitle ? (
              <Text variant="body" tone="secondary">
                {detail.course.subtitle}
              </Text>
            ) : null}
          </View>

          <View style={styles.metaRow}>
            <Badge label={DIFFICULTY_LABELS[detail.course.difficulty]} tone="neutral" />
            {typeof detail.course.lessonCount === 'number' && detail.course.lessonCount > 0 ? (
              <Badge
                label={TR_STRINGS.learning.lessonsCount(detail.course.lessonCount)}
                tone="neutral"
              />
            ) : null}
            {typeof detail.course.estimatedMinutes === 'number' &&
            detail.course.estimatedMinutes > 0 ? (
              <Badge
                label={TR_STRINGS.learning.durationMinutes(detail.course.estimatedMinutes)}
                tone="neutral"
              />
            ) : null}
          </View>

          {detail.instructorName ? (
            <Card testID="course-instructor-card">
              <Text variant="caption" tone="secondary">
                Eğitmen
              </Text>
              <Text variant="cardTitle">{detail.instructorName}</Text>
              {detail.instructorTitle ? (
                <Text variant="caption" tone="secondary">
                  {detail.instructorTitle}
                </Text>
              ) : null}
            </Card>
          ) : null}

          {detail.enrollment && detail.progress ? (
            <Progress value={detail.progress.percent} showPercent label="İlerleme" />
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
                <Card>
                  <Text variant="sectionTitle">Açıklama</Text>
                  <Text variant="body" tone="secondary">
                    {detail.course.description}
                  </Text>
                </Card>
              ) : null}

              {detail.outcomes.length > 0 ? (
                <Card>
                  <Text variant="sectionTitle">Kazanımlar</Text>
                  <View style={styles.bulletList}>
                    {detail.outcomes.map((item) => (
                      <Text key={item} variant="body" tone="secondary">
                        • {item}
                      </Text>
                    ))}
                  </View>
                </Card>
              ) : null}

              {detail.prerequisites.length > 0 ? (
                <Card>
                  <Text variant="sectionTitle">Ön Koşullar</Text>
                  <View style={styles.bulletList}>
                    {detail.prerequisites.map((item) => (
                      <Text key={item} variant="body" tone="secondary">
                        • {item}
                      </Text>
                    ))}
                  </View>
                </Card>
              ) : null}

              {detail.targetAudience ? (
                <Card>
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
  const { session } = useAuthGate();
  const services = useOptionalAppServices();
  const localLearning = detailProps.localLearning ?? services?.localLearning ?? null;
  const queryClient = useQueryClient();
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
  const accountId = detailProps.accountIdOverride !== undefined
    ? detailProps.accountIdOverride : (session?.user.id ?? null);
  const enrollmentQuery = useQuery({
    queryKey: ['account', accountId, 'local', 'enrollments'],
    enabled: Boolean(localLearning && accountId),
    queryFn: async () => {
      const result = await localLearning!.listEnrollments();
      if (!result.ok) throw result.error;
      return result.data.items;
    },
  });
  const enrollment = enrollmentQuery.data?.find((item) => item.enrollment.courseId === detail?.id);
  const [localError, setLocalError] = useState<string | null>(null);
  const enrollMutation = useMutation({
    mutationFn: async () => {
      const result = await localLearning!.enroll({ courseId: detail!.id, operationId: createUiOperationId('enroll') });
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: async () => { setLocalError(null); await queryClient.invalidateQueries({ queryKey: ['account', accountId, 'local', 'enrollments'] }); },
    onError: (error) => setLocalError(error instanceof AppError ? error.safeMessage : TR_STRINGS.common.errorFallback),
  });

  if (accountId && detail && !localLearning) {
    return <AuthenticatedCourseDetailScreen {...detailProps} courseId={detail.id} />;
  }

  return (
    <Screen scroll maxWidth="reading" testID="course-detail-screen">
      <Header title="Kurs Detayı" showBack onBack={() => router.back()} />
      {detailQuery.isLoading ? (
        <View style={styles.skeletonBlock} testID="course-loading-skeleton">
          <Skeleton height={190} />
          <Skeleton height={32} width="80%" />
          <Skeleton height={52} />
        </View>
      ) : detailQuery.error ? (
        <ErrorState
          message={detailQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => { void detailQuery.refetch(); }}
          testID="course-error-state"
        />
      ) : !detail ? (
        <EmptyState
          title="Kurs bulunamadı"
          description="Aradığınız kurs kaldırılmış veya erişime kapalı olabilir."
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
          primaryLabel={!accountId ? 'Giriş Yap' : enrollment ? (enrollment.progress.lastLessonId ? 'Devam et' : 'Başla') : 'Kursa Kaydol'}
          primaryLoading={Boolean(accountId && localLearning && (enrollmentQuery.isLoading || enrollMutation.isPending))}
          primaryDisabled={Boolean(accountId && localLearning && enrollmentQuery.isError)}
          localError={enrollmentQuery.isError ? 'Kayıt durumu yüklenemedi. Yeniden deneyin.' : localError}
          onRetry={enrollmentQuery.isError ? () => void enrollmentQuery.refetch() : undefined}
          onLessonOpen={enrollment ? (lessonId) => router.push({ pathname: '/lesson/[id]', params: { id: lessonId, courseId: detail.id } }) : undefined}
          onSignIn={() => {
            if (accountId && localLearning) {
              if (!enrollment) { enrollMutation.mutate(); return; }
              const lessonId = enrollment.progress.lastLessonId ?? detail.modules.flatMap((module) => module.lessons)[0]?.id;
              if (lessonId) router.push({ pathname: '/lesson/[id]', params: { id: lessonId, courseId: detail.id } });
              else setLocalError('Bu kursta açılabilecek ders bulunmuyor.');
              return;
            }
            if (!accountId) {
              setGateVisible(true);
              return;
            }
            rememberPendingProtectedPath(`/course/${encodeURIComponent(slug)}`);
            router.push('/(auth)/login');
          }}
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
  localError,
  onRetry,
  onLessonOpen,
}: {
  detail: PublicCatalogCourseDetail;
  onSignIn: () => void;
  onExplore: () => void;
  onPreview?: () => void;
  onOpenCurriculum?: () => void;
  primaryLabel?: string;
  primaryLoading?: boolean;
  primaryDisabled?: boolean;
  localError?: string | null;
  onRetry?: () => void;
  onLessonOpen?: (lessonId: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<DetailTab>('about');
  const { colors } = useTheme();
  return (
    <>
      <View style={styles.coverWrap}>
        {detail.coverUrl ? (
          <Image source={{ uri: detail.coverUrl }} style={styles.coverImage} resizeMode="cover" accessibilityLabel={detail.title} />
        ) : (
          <CourseCover aspectRatio={16 / 9} radius={RADIUS.card} icon={getSubjectVisual(detail.category?.name ?? detail.title).icon} tone={getSubjectVisual(detail.category?.name ?? detail.title).tone} />
        )}
      </View>
      <View style={styles.titleBlock}>
        {detail.category ? <Badge label={detail.category.name} tone="info" /> : null}
        <Text variant="pageTitle">{detail.title}</Text>
        {detail.subtitle ? <Text variant="body" tone="secondary">{detail.subtitle}</Text> : null}
      </View>
      <View style={styles.metaRow}>
        <Badge label={DIFFICULTY_LABELS[detail.difficulty]} tone="neutral" />
        {typeof detail.modules.reduce((count, module) => count + module.lessons.length, 0) === 'number' ? (
          <Badge label={TR_STRINGS.learning.lessonsCount(detail.modules.reduce((count, module) => count + module.lessons.length, 0))} tone="neutral" />
        ) : null}
        {typeof detail.estimatedMinutes === 'number' && detail.estimatedMinutes > 0 ? (
          <Badge label={TR_STRINGS.learning.durationMinutes(detail.estimatedMinutes)} tone="neutral" />
        ) : null}
      </View>
      <Button label={primaryLabel} onPress={onSignIn} loading={primaryLoading} disabled={primaryDisabled} fullWidth size="lg" testID="course-primary-cta" />
      {localError ? <ErrorState message={localError} onRetry={onRetry} /> : null}
      {onPreview ? <Button label="Dersi önizle" variant="secondary" onPress={onPreview} fullWidth /> : null}
      
      {primaryLabel === 'Giriş Yap' ? <Text variant="caption" tone="secondary">Kursun açıklaması ve müfredat başlıkları herkese açıktır. Ders içeriğine erişmek için hesabınızla giriş yapın.</Text> : null}
      <Segment
        options={[{ value: 'about', label: 'Hakkında' }, { value: 'curriculum', label: 'Müfredat' }]}
        value={activeTab}
        onChange={setActiveTab}
        testID="course-detail-segment"
      />
      {activeTab === 'about' ? (
        detail.description ? (
          <Card><Text variant="sectionTitle">Açıklama</Text><Text variant="body" tone="secondary">{detail.description}</Text></Card>
        ) : <EmptyState title="Kurs açıklaması bulunmuyor" icon="information-circle-outline" />
      ) : detail.modules.length === 0 ? (
        <EmptyState title="Müfredat henüz eklenmedi" icon="list-outline" testID="course-empty-curriculum" />
      ) : (
        <View style={styles.publicCurriculum} testID="course-public-curriculum">
          {detail.modules.map((module, index) => (
            <View key={module.id} style={styles.publicModule}>
              <View
                style={[styles.publicModuleHeader, { backgroundColor: colors.surfaceMuted }]}
                testID="course-public-module-header"
              >
                <Text variant="caption" tone="secondary">MODÜL {index + 1}</Text>
                <Text variant="cardTitle">{module.title}</Text>
                {module.description ? (
                  <Text variant="body" tone="secondary">{module.description}</Text>
                ) : null}
              </View>
              <View
                style={[styles.publicLessonRail, { borderLeftColor: colors.border.subtle }]}
                testID="course-public-lesson-list"
              >
                {module.lessons.map((lesson, lessonIndex) => (
                  <Pressable
                    key={lesson.id}
                    testID="course-public-lesson-header"
                    accessibilityRole={onLessonOpen ? 'button' : undefined}
                    accessibilityLabel={`${index + 1}.${lessonIndex + 1} ${lesson.title}`}
                    accessibilityState={{ disabled: !onLessonOpen }}
                    disabled={!onLessonOpen}
                    onPress={onLessonOpen ? () => onLessonOpen(lesson.id) : undefined}
                    style={({ pressed }) => [styles.publicLessonRow, pressed && onLessonOpen ? styles.publicLessonPressed : null]}
                  >
                    <View
                      style={[
                        styles.publicLessonIcon,
                        { backgroundColor: onLessonOpen ? colors.accent.subtle : colors.surface },
                      ]}
                    >
                      <Icon
                        name={onLessonOpen ? 'play' : 'lock-closed-outline'}
                        size={14}
                        tone={onLessonOpen ? 'accent' : 'muted'}
                      />
                    </View>
                    <View style={styles.publicLessonBody}>
                      <Text variant="caption" tone="secondary" tabular>
                        {index + 1}.{lessonIndex + 1}
                      </Text>
                      <Text variant="body" tone={onLessonOpen ? 'primary' : 'secondary'}>
                        {lesson.title}
                      </Text>
                    </View>
                    {onLessonOpen ? (
                      <Icon name="chevron-forward" size={18} tone="muted" />
                    ) : (
                      <Text variant="caption" tone="muted">Kayıt gerekli</Text>
                    )}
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
  // Local authority has no Supabase catalog: both id and slug links resolve through the local catalog.
  const localMode = Boolean(appServices?.localLearning || appServices?.publicCatalog);
  const isPublicSlug = props.publicSlug ?? (localMode || !/^course-[a-z0-9-]+$/i.test(props.courseId));
  if (isPublicSlug) {
    return <PublicCourseDetailScreen slug={props.courseId} repo={props.publicCatalogRepo ?? appServices?.publicCatalog ?? null} detailProps={props} />;
  }
  return <AuthenticatedCourseDetailScreen {...props} />;
}

const styles = StyleSheet.create({
  skeletonBlock: {
    gap: SPACING.lg,
  },
  coverWrap: {
    width: '100%',
    overflow: 'hidden',
  },
  coverImage: {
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
  tabContent: {
    gap: SPACING.md,
  },
  bulletList: {
    gap: SPACING.xs,
    marginTop: SPACING.xs,
  },
  publicCurriculum: {
    gap: SPACING.lg,
  },
  publicModule: {
    gap: SPACING.sm,
  },
  publicModuleHeader: {
    borderRadius: RADIUS.row,
    padding: SPACING.md,
    gap: 2,
  },
  publicLessonRail: {
    marginLeft: SPACING.sm,
    paddingLeft: SPACING.md,
    borderLeftWidth: 2,
    gap: SPACING.xs,
  },
  publicLessonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 52,
    paddingVertical: SPACING.xs,
  },
  publicLessonPressed: {
    opacity: 0.72,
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
    gap: 2,
  },
});
