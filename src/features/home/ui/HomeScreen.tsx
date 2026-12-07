import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { UserId } from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { useBookmarks, useSetBookmark } from '@/features/bookmarks/hooks/useBookmarks';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogCourseSummary, PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { useCatalogBrowse } from '@/features/courses/hooks/useCatalogBrowse';
import { useLearnerCourses } from '@/features/courses/hooks/useCatalog';
import { UserAvatar } from '@/features/profile/ui/UserAvatar';
import { useOptionalAppUpdate } from '@/features/updates/providers/UpdateProvider';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { translateText, useLanguage } from '@/localization/languageStore';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useTabBarInset } from '@/design-system/navigation';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import {
  BrandLogo,
  Button,
  Card,
  EmptyState,
  Icon,
  ErrorState,
  IconButton,
  OfflineBanner,
  Screen,
  SearchField,
  Skeleton,
  Snackbar,
  Text,
} from '@/design-system/primitives';
import { HomeSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import { CategoryCard, ContinueCard, ContinueCourseCard, CourseCard } from '@/design-system/learning';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import {
  buildBookmarkLookup,
  createUiOperationId,
  DIFFICULTY_LABELS,
  getDefaultBookmarkRepo,
  getDefaultCatalogRepo,
  getDistinctCategoryLabel,
  isOfflineError,
} from '@/features/discovery/ui/catalogUiHelpers';

export interface ContinueLearningSummary {
  readonly courseId: string;
  readonly courseTitle: string;
  readonly lessonId: string | null;
  readonly lessonTitle: string;
  readonly categoryName?: string | null;
  readonly progressPercent: number;
}

export interface HomeScreenProps {
  catalogRepo?: SupabaseCatalogRepository;
  publicCatalogRepo?: PublicCatalogRepository;
  bookmarkRepo?: SupabaseBookmarkRepository;
  profileRepo?: SupabaseProfileRepository;
  accountIdOverride?: UserId | null;
  continueLearning?: ContinueLearningSummary | null;
  isOffline?: boolean;
}

export function HomeScreen({
  catalogRepo,
  publicCatalogRepo,
  bookmarkRepo,
  profileRepo,
  accountIdOverride,
  continueLearning: continueLearningOverride,
  isOffline = false,
}: HomeScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const { colors } = useTheme();
  const appUpdate = useOptionalAppUpdate();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);
  const { tabBarHeight, safeBottomInset } = useTabBarInset();
  const { width: viewportWidth, gutter, isMediumOrLarger } = useWindowSizeClass();

  const appServices = useOptionalAppServices();
  const resolvedCatalogRepo = useMemo(
    () => catalogRepo ?? appServices?.catalog ?? getDefaultCatalogRepo(),
    [catalogRepo, appServices],
  );
  const activePublicCatalogRepo = publicCatalogRepo ?? appServices?.publicCatalog ?? null;
  const browse = useCatalogBrowse(
    activePublicCatalogRepo,
    resolvedCatalogRepo,
    { sort: 'newest', limit: 10 },
    true,
    accountId,
  );
  const resolvedProfileRepo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );
  const resolvedBookmarkRepo = useMemo(
    () => bookmarkRepo ?? appServices?.bookmarks ?? getDefaultBookmarkRepo(),
    [bookmarkRepo, appServices],
  );
  const learnerQuery = useLearnerCourses(resolvedCatalogRepo, accountId, false, continueLearningOverride === undefined, true);
  const completedLearnerQuery = useLearnerCourses(resolvedCatalogRepo, accountId, true, Boolean(accountId) && continueLearningOverride === undefined, false);
  useEffect(() => {
    if (learnerQuery.hasNextPage && !learnerQuery.isFetchingNextPage) void learnerQuery.fetchNextPage();
  }, [learnerQuery]);
  useEffect(() => {
    if (completedLearnerQuery.hasNextPage && !completedLearnerQuery.isFetchingNextPage) void completedLearnerQuery.fetchNextPage();
  }, [completedLearnerQuery]);
  const latest = learnerQuery.data?.pages.flatMap((page) => page.items)[0];
  const completedLearnerCount = completedLearnerQuery.data?.pages.flatMap((page) => page.items).length ?? 0;
  const enrolledEntries = useMemo(() => {
    const active = learnerQuery.data?.pages.flatMap((page) => page.items) ?? [];
    const completed = completedLearnerQuery.data?.pages.flatMap((page) => page.items) ?? [];
    const merged = new Map<string, (typeof active)[number]>();
    for (const entry of [...active, ...completed]) {
      if (!merged.has(entry.course.id)) merged.set(entry.course.id, entry);
    }
    return [...merged.values()].sort((a, b) => {
      const aActive = a.progress.completedAt ? 1 : 0;
      const bActive = b.progress.completedAt ? 1 : 0;
      if (aActive !== bActive) return aActive - bActive;
      return (b.progress.lastActivityAt ?? '').localeCompare(a.progress.lastActivityAt ?? '');
    });
  }, [learnerQuery.data, completedLearnerQuery.data]);
  const continueLearning = continueLearningOverride !== undefined
    ? continueLearningOverride
    : latest
        ? {
            courseId: latest.course.id, courseTitle: latest.course.title,
            lessonId: latest.progress.lastLessonId, lessonTitle: latest.lastLessonTitle ?? 'Derse başla',
            categoryName: latest.course.category?.name, progressPercent: latest.progress.percent,
          }
        : null;
  const bookmarksQuery = useBookmarks(resolvedBookmarkRepo, accountId);
  const setBookmarkMutation = useSetBookmark(resolvedBookmarkRepo, accountId);

  const notificationsRepo = appServices?.notifications ?? null;
  const notificationsQuery = useQuery({
    queryKey: ['account', accountId, 'notifications', 'home-inbox'],
    enabled: Boolean(accountId && notificationsRepo),
    staleTime: 60_000,
    queryFn: async () => {
      const result = await notificationsRepo!.listNotifications({ limit: 50 });
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const unreadNotificationCount =
    notificationsQuery.data?.items.filter((item) => !item.read).length ?? 0;

  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  const bookmarkLookup = useMemo(
    () => buildBookmarkLookup(bookmarksQuery.data),
    [bookmarksQuery.data],
  );

  const categories = browse.categoriesQuery.data ?? [];
  const courses = browse.coursesQuery.data?.items ?? [];
  const online = useOnlineStatus();
  const hasCachedHomeContent = courses.length > 0 || categories.length > 0;

  const showOfflineBanner =
    !online ||
    isOffline ||
    Boolean(session?.isOfflineCached) ||
    isOfflineError(browse.categoriesQuery.error) ||
    isOfflineError(browse.coursesQuery.error);

  

  const handleBookmarkPress = (course: Pick<PublicCatalogCourseSummary, 'id'>) => {
    const existing = bookmarkLookup.get(course.id);
    const desiredState = !existing;
    setBookmarkMutation.mutate(
      {
        itemType: 'course',
        itemId: course.id,
        desiredState,
        expectedRevision: existing?.revision ?? 0,
        operationId: createUiOperationId('home-bookmark'),
      },
      {
        onError: (err) => {
          setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
        },
      },
    );
  };

  const handleOpenEnrolled = (entry: (typeof enrolledEntries)[number]) => {
    if (entry.progress.completedAt) {
      router.push(`/course/${entry.course.id}`);
      return;
    }
    if (entry.progress.lastLessonId) {
      router.push({ pathname: '/lesson/[id]', params: { id: entry.progress.lastLessonId, courseId: entry.course.id } });
      return;
    }
    router.push(`/course/${entry.course.id}`);
  };

  const handleContinue = () => {
    if (!continueLearning) return;
    if (continueLearning.lessonId) {
      router.push({ pathname: '/lesson/[id]', params: { id: continueLearning.lessonId, courseId: continueLearning.courseId } });
    } else {
      router.push(`/course/${continueLearning.courseId}`);
    }
  };

  const isLoading = browse.categoriesQuery.isLoading || browse.coursesQuery.isLoading;
  const primaryError = browse.categoriesQuery.error ?? browse.coursesQuery.error;
  const continueCardWidth = Math.min(
    312,
    Math.max(252, Math.round(viewportWidth * (isMediumOrLarger ? 0.42 : 0.78))),
  );
  const featuredCardWidth = isMediumOrLarger ? 264 : 240;
  const featuredCardMinHeight = isMediumOrLarger ? 264 : 248;

  const enrolledKeyExtractor = useCallback((item: (typeof enrolledEntries)[number]) => item.course.id, []);
  const categoryKeyExtractor = useCallback((item: (typeof categories)[number]) => item.slug, []);
  const courseKeyExtractor = useCallback((item: PublicCatalogCourseSummary) => item.id, []);

  const renderEnrolledItem = useCallback(
    ({ item }: { item: (typeof enrolledEntries)[number] }) => (
      <ContinueCourseCard
        width={continueCardWidth}
        title={item.course.title}
        lessonTitle={item.lastLessonTitle}
        categoryName={item.course.category?.name}
        categorySlug={item.course.category?.slug}
        coverUrl={item.course.coverUrl}
        progressPercent={item.progress.percent}
        completedLessons={item.progress.completedLessons}
        totalLessons={item.progress.totalLessons}
        completed={Boolean(item.progress.completedAt)}
        onPress={() => handleOpenEnrolled(item)}
        testID={`home-enrolled-${item.course.id}`}
      />
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [continueCardWidth],
  );

  const renderCategoryItem = useCallback(
    ({ item }: { item: (typeof categories)[number] }) => (
      <View style={styles.categoryItem}>
        <CategoryCard
          title={item.name}
          onPress={() => router.push({ pathname: '/(tabs)/explore', params: { category: item.slug } })}
          testID={`home-category-${item.slug}`}
        />
      </View>
    ),
    [router],
  );

  const renderCourseItem = useCallback(
    ({ item }: { item: PublicCatalogCourseSummary }) => (
      <CourseCard
        courseId={item.id}
        variant="rail"
        title={item.title}
        categoryName={getDistinctCategoryLabel(item.category?.name, item.title)}
        categorySlug={item.category?.slug ?? item.category?.name}
        difficultyLabel={DIFFICULTY_LABELS[item.difficulty]}
        coverUrl={item.coverUrl}
        estimatedMinutes={item.estimatedMinutes}
        bookmarked={Boolean(accountId && !activePublicCatalogRepo && bookmarkLookup.has(item.id))}
        onPress={() => router.push(`/course/${activePublicCatalogRepo ? item.slug : item.id}`)}
        onBookmarkPress={accountId && !activePublicCatalogRepo ? () => handleBookmarkPress(item) : undefined}
        style={{ width: featuredCardWidth, minHeight: featuredCardMinHeight }}
        testID={`home-course-${item.id}`}
      />
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accountId, activePublicCatalogRepo, bookmarkLookup, featuredCardWidth, featuredCardMinHeight, router],
  );

  return (
    <Screen
      scroll
      tabBarHeight={tabBarHeight}
      safeBottomInset={safeBottomInset}
      testID="tab-slot-home"
    >
      <View style={styles.headerRow}>
        <View style={styles.brandBlock}>
          {viewportWidth < 768 ? <BrandLogo size={44} /> : null}
        </View>
        <View style={styles.headerActions}>
          {appUpdate?.hasPendingUpdate ? (
            <View style={styles.actionBadgeWrap}>
              <IconButton
                name="cloud-download-outline"
                variant="surface"
                accessibilityLabel="Yazılım güncellemesi mevcut"
                onPress={() => appUpdate?.openModal()}
                testID="home-update-button"
              />
              <View
                pointerEvents="none"
                style={[
                  styles.notificationDot,
                  { backgroundColor: colors.danger, borderColor: colors.canvas },
                ]}
                testID="home-update-dot"
              />
            </View>
          ) : null}
          {accountId ? (
            <View style={styles.actionBadgeWrap}>
              <IconButton
                name="notifications-outline"
                variant="surface"
                accessibilityLabel={
                  unreadNotificationCount > 0
                    ? `Bildirimler, ${unreadNotificationCount} okunmamış`
                    : 'Bildirimler'
                }
                onPress={() => router.push('/notifications')}
                testID="home-notifications-button"
              />
              {unreadNotificationCount > 0 ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.notificationDot,
                    { backgroundColor: colors.danger, borderColor: colors.canvas },
                  ]}
                  testID="home-notifications-unread-dot"
                />
              ) : null}
            </View>
          ) : null}
          {accountId ? (
            <UserAvatar
              accountId={accountId}
              profileRepo={resolvedProfileRepo}
              size={44}
              onPress={() => router.push('/profile')}
              testID="home-profile-button"
            />
          ) : (
            <IconButton
              name="person-circle-outline"
              variant="surface"
              accessibilityLabel="Profil"
              onPress={() => router.push('/profile')}
              testID="home-profile-button"
            />
          )}
        </View>
      </View>

      <OfflineBanner
        visible={showOfflineBanner}
        message={!online && !hasCachedHomeContent ? 'İnternet bağlantısı yok. Bağlantı kurulduğunda içerikler yüklenecek.' : undefined}
        testID="home-offline-banner"
      />

      <Pressable
        testID="home-search-trigger"
        accessibilityRole="search"
        accessibilityLabel="Kurs ve konu ara"
        onPress={() => router.push('/(tabs)/search')}
      >
        <View pointerEvents="none">
          <SearchField
            editable={false}
            placeholder="Kurs veya konu ara..."
            value=""
          />
        </View>
      </Pressable>

      {isLoading ? (
        <HomeSkeleton />
      ) : primaryError && courses.length === 0 && categories.length === 0 ? (
        <ErrorState
          message={primaryError.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => {
            void browse.categoriesQuery.refetch();
            void browse.coursesQuery.refetch();
          }}
          testID="home-error-state"
        />
      ) : (
        <>
          <View style={styles.section}>
            {continueLearningOverride !== undefined && continueLearning ? (
              <ContinueCard
                courseTitle={continueLearning.courseTitle}
                lessonTitle={continueLearning.lessonTitle}
                categoryName={continueLearning.categoryName}
                progressPercent={continueLearning.progressPercent}
                ctaLabel={continueLearning.progressPercent > 0 ? 'Devam Et' : 'Başla'}
                onContinue={handleContinue}
                testID="home-continue-card"
              />
            ) : accountId && enrolledEntries.length > 0 ? (
              <View style={styles.enrolledSection} testID="home-enrolled-carousel">
                <HomeSectionHeader
                  title="Öğrenmeye Devam Et"
                  actionLabel="Tümü"
                  onAction={() => router.push('/(tabs)/my-learning')}
                  actionTestID="home-enrolled-all"
                />
                <FlatList
                  horizontal
                  data={enrolledEntries}
                  keyExtractor={enrolledKeyExtractor}
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={continueCardWidth + SPACING.md}
                  decelerationRate="fast"
                  initialNumToRender={5}
                  maxToRenderPerBatch={5}
                  windowSize={3}
                  contentContainerStyle={[styles.railContent, { paddingRight: gutter }]}
                  renderItem={renderEnrolledItem}
                />
              </View>
            ) : !accountId && continueLearningOverride === undefined ? (
              <HomeLearnerNotice
                testID="home-guest-discovery"
                icon="compass-outline"
                title="Öğrenmeye başlayın"
                description="Açık kursları keşfedin; ilerlemeniz hesabınıza bağlanır."
                actionLabel={TR_STRINGS.learning.exploreCourses}
                onAction={() => router.push('/(tabs)/explore')}
              />
            ) : (learnerQuery.isLoading || completedLearnerQuery.isLoading) && accountId && continueLearningOverride === undefined ? (
              <Skeleton height={96} />
            ) : completedLearnerCount > 0 && continueLearningOverride === undefined ? (
              <HomeLearnerNotice
                testID="home-completed-summary"
                icon="checkmark-circle-outline"
                title="Tüm kurslarınızı tamamladınız"
                description={`${completedLearnerCount} kurs tamamlandı. Yeni bir öğrenme yoluna göz atın.`}
                actionLabel="Kursları Keşfet"
                onAction={() => router.push('/(tabs)/explore')}
                tone="success"
              />
            ) : (learnerQuery.error || completedLearnerQuery.error) && continueLearningOverride === undefined ? (
              <ErrorState message={(learnerQuery.error ?? completedLearnerQuery.error)?.safeMessage || TR_STRINGS.common.errorFallback} onRetry={() => { void learnerQuery.refetch(); void completedLearnerQuery.refetch(); }} />
            ) : (
              <HomeLearnerNotice
                testID="home-empty-continue"
                icon="compass-outline"
                title="Henüz bir kursa kaydolmadınız"
                description="İlginizi çeken bir kurs seçerek öğrenmeye başlayabilirsiniz."
                actionLabel={TR_STRINGS.learning.exploreCourses}
                onAction={() => router.push('/(tabs)/explore')}
              />
            )}
          </View>

          {categories.length > 0 ? (
            <View style={styles.section}>
              <HomeSectionHeader
                title="Kategoriler"
                actionLabel="Tümü"
                onAction={() => router.push('/categories' as Href)}
                actionTestID="home-categories-all"
              />
              <FlatList
                horizontal
                data={categories}
                keyExtractor={categoryKeyExtractor}
                showsHorizontalScrollIndicator={false}
                initialNumToRender={5}
                maxToRenderPerBatch={5}
                windowSize={3}
                contentContainerStyle={[styles.railContent, { paddingRight: gutter }]}
                renderItem={renderCategoryItem}
              />
            </View>
          ) : null}
          {browse.categoriesQuery.error && categories.length === 0 && courses.length > 0 ? (
            <ErrorState
              message={browse.categoriesQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
              onRetry={() => void browse.categoriesQuery.refetch()}
              testID="home-categories-error"
            />
          ) : null}

          {courses.length > 0 ? (
            <View style={styles.section}>
              <HomeSectionHeader
                title="Öne çıkan kurslar"
                actionLabel="Tümü"
                onAction={() => router.push('/(tabs)/explore')}
                actionTestID="home-courses-all"
              />
              <FlatList
                horizontal
                data={courses}
                keyExtractor={courseKeyExtractor}
                showsHorizontalScrollIndicator={false}
                initialNumToRender={5}
                maxToRenderPerBatch={5}
                windowSize={3}
                contentContainerStyle={[styles.railContent, { paddingRight: gutter }]}
                renderItem={renderCourseItem}
              />
            </View>
          ) : null}
          {browse.coursesQuery.error && courses.length === 0 && categories.length > 0 ? (
            <ErrorState
              message={browse.coursesQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
              onRetry={() => void browse.coursesQuery.refetch()}
              testID="home-courses-error"
            />
          ) : null}
          {!isLoading && !primaryError && courses.length === 0 && categories.length > 0 ? (
            <EmptyState
              title="Henüz yayınlanmış kurs yok"
              description="Yeni kurslar yayımlandığında burada görünecek."
              icon="book-outline"
              testID="home-no-courses"
            />
          ) : null}
        </>
      )}

      <Snackbar
        visible={Boolean(snackbarMessage)}
        message={snackbarMessage ?? ''}
        tone="danger"
        actionLabel={TR_STRINGS.common.close}
        onAction={() => setSnackbarMessage(null)}
        testID="home-snackbar"
      />
    </Screen>
  );
}

function HomeSectionHeader({
  title,
  actionLabel,
  onAction,
  actionTestID,
}: {
  readonly title: string;
  readonly actionLabel: string;
  readonly onAction: () => void;
  readonly actionTestID?: string;
}) {
  const language = useLanguage();

  return (
    <View style={styles.sectionHeading}>
      <Text variant="sectionTitle" numberOfLines={1} ellipsizeMode="tail" style={styles.sectionTitle}>
        {title}
      </Text>
      <Pressable
        testID={actionTestID}
        accessibilityRole="button"
        accessibilityLabel={`${translateText(actionLabel, language)}, ${translateText(title, language)}`}
        onPress={onAction}
        style={({ pressed }) => [styles.sectionAction, pressed ? styles.sectionActionPressed : null]}
      >
        <Text variant="label" tone="accent">{actionLabel}</Text>
      </Pressable>
    </View>
  );
}

function HomeLearnerNotice({
  testID,
  icon,
  title,
  description,
  actionLabel,
  onAction,
  tone = 'accent',
}: {
  readonly testID: string;
  readonly icon: React.ComponentProps<typeof Icon>['name'];
  readonly title: string;
  readonly description: string;
  readonly actionLabel: string;
  readonly onAction: () => void;
  readonly tone?: 'accent' | 'success';
}) {
  const { colors } = useTheme();
  return (
    <Card testID={testID} style={styles.learnerNotice}>
      <View style={styles.learnerNoticeRow}>
        <View
          style={[
            styles.noticeIconBadge,
            { backgroundColor: tone === 'success' ? colors.successSubtle : colors.brand.soft },
          ]}
        >
          <Icon
            name={icon}
            size={22}
            color={tone === 'success' ? colors.success : colors.brand.primary}
          />
        </View>
        <View style={styles.flex1}>
          <Text variant="cardTitle">{title}</Text>
          <Text variant="bodySmall" tone="secondary">{description}</Text>
        </View>
      </View>
      <Button label={actionLabel} variant="secondary" size="md" onPress={onAction} />
    </Card>
  );
}

const styles = StyleSheet.create({
  enrolledSection: {
    gap: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingTop: SPACING.xs,
  },
  brandBlock: {
    flex: 1,
    gap: SPACING.xs,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  actionBadgeWrap: {
    position: 'relative',
  },
  notificationDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 10,
    height: 10,
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.thin,
  },
  section: {
    gap: SPACING.md,
  },
  sectionHeading: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  sectionTitle: {
    flex: 1,
    minWidth: 0,
  },
  sectionAction: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingLeft: SPACING.sm,
  },
  sectionActionPressed: {
    opacity: 0.72,
  },
  railContent: {
    gap: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  categoryItem: {
    width: 148,
  },
  learnerNotice: {
    gap: SPACING.md,
  },
  learnerNoticeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
  },
  noticeIconBadge: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
});
