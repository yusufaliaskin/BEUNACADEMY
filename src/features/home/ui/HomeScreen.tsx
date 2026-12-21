import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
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
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { translateText, useLanguage } from '@/localization/languageStore';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useTabBarInset } from '@/design-system/navigation';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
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
  getFocusRingStyle,
  useFocusRing,
} from '@/design-system/primitives';
import { HomeSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import { CategoryCard, ContinueCard, ContinueCourseCard, CourseCard } from '@/design-system/learning';
import {
  BORDER_WIDTH,
  LAYOUT_SPACING,
  RADIUS,
  SPACING,
  TYPOGRAPHY_SCALE,
} from '@/design-system/tokens';
import { useContentRevealMotion } from '@/design-system/motion';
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
  const {
    accountId,
    isAuthenticated,
    isBootstrapping,
    canAccessPersonalData,
    isOfflineCached,
  } = usePersonalAccountScope(accountIdOverride);
  const personalAccountId = canAccessPersonalData ? accountId : null;
  const { colors, fontScale } = useTheme();
  const appUpdate = useOptionalAppUpdate();
  const { tabBarHeight, safeBottomInset } = useTabBarInset();
  const { width: viewportWidth, gutter, isMediumOrLarger } = useWindowSizeClass();
  const { focused: searchFocused, focusRingProps: searchFocusRingProps } = useFocusRing();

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
    personalAccountId,
  );
  const resolvedProfileRepo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );
  const resolvedBookmarkRepo = useMemo(
    () => bookmarkRepo ?? appServices?.bookmarks ?? getDefaultBookmarkRepo(),
    [bookmarkRepo, appServices],
  );
  const canQueryLearner = canAccessPersonalData && Boolean(personalAccountId) && continueLearningOverride === undefined;
  const learnerQuery = useLearnerCourses(resolvedCatalogRepo, personalAccountId, false, canQueryLearner, true);
  const completedLearnerQuery = useLearnerCourses(resolvedCatalogRepo, personalAccountId, true, canQueryLearner, false);
  const { hasNextPage: hasMoreActive, isFetchingNextPage: isFetchingMoreActive, fetchNextPage: fetchMoreActive } = learnerQuery;
  const {
    hasNextPage: hasMoreCompleted,
    isFetchingNextPage: isFetchingMoreCompleted,
    fetchNextPage: fetchMoreCompleted,
  } = completedLearnerQuery;
  useEffect(() => {
    if (canQueryLearner && hasMoreActive && !isFetchingMoreActive) {
      void fetchMoreActive();
    }
  }, [canQueryLearner, fetchMoreActive, hasMoreActive, isFetchingMoreActive]);
  useEffect(() => {
    if (canQueryLearner && hasMoreCompleted && !isFetchingMoreCompleted) {
      void fetchMoreCompleted();
    }
  }, [canQueryLearner, fetchMoreCompleted, hasMoreCompleted, isFetchingMoreCompleted]);
  const enrolledEntries = useMemo(() => {
    if (!canAccessPersonalData || !personalAccountId) return [];
    const active = (learnerQuery.data?.pages.flatMap((page) => page.items) ?? [])
      .filter((entry) => entry.progress.profileId === personalAccountId && !entry.progress.completedAt);
    const merged = new Map<string, (typeof active)[number]>();
    for (const entry of active) {
      if (!merged.has(entry.course.id)) merged.set(entry.course.id, entry);
    }
    return [...merged.values()].sort((a, b) =>
      (b.progress.lastActivityAt ?? '').localeCompare(a.progress.lastActivityAt ?? ''),
    );
  }, [canAccessPersonalData, personalAccountId, learnerQuery.data]);
  const completedLearnerCount = useMemo(() => {
    if (!canAccessPersonalData || !personalAccountId) return 0;
    return (completedLearnerQuery.data?.pages.flatMap((page) => page.items) ?? [])
      .filter((entry) => entry.progress.profileId === personalAccountId)
      .length;
  }, [canAccessPersonalData, personalAccountId, completedLearnerQuery.data]);
  const latest = enrolledEntries[0];
  const canShowContinueLearning =
    isAuthenticated &&
    !isBootstrapping &&
    Boolean(personalAccountId) &&
    canAccessPersonalData;
  const continueLearning = canShowContinueLearning && continueLearningOverride !== undefined
    ? continueLearningOverride
    : canShowContinueLearning && latest
        ? {
            courseId: latest.course.id, courseTitle: latest.course.title,
            lessonId: latest.progress.lastLessonId, lessonTitle: latest.lastLessonTitle ?? 'Derse başla',
            categoryName: latest.course.category?.name, progressPercent: latest.progress.percent,
          }
        : null;
  const bookmarksQuery = useBookmarks(resolvedBookmarkRepo, personalAccountId);
  const setBookmarkMutation = useSetBookmark(resolvedBookmarkRepo, personalAccountId);

  const notificationsRepo = appServices?.notifications ?? null;
  const notificationsQuery = useQuery({
    queryKey: ['account', personalAccountId ?? 'anonymous', 'notifications', 'home-inbox'],
    enabled: canAccessPersonalData && Boolean(personalAccountId && notificationsRepo),
    staleTime: 60_000,
    queryFn: async () => {
      const result = await notificationsRepo!.listNotifications({ limit: 50 });
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const unreadNotificationCount = useMemo(
    () => notificationsQuery.data?.items.filter((item) => !item.read).length ?? 0,
    [notificationsQuery.data],
  );

  const notificationDotStyle = useMemo(() => ({
    backgroundColor: colors.danger,
    borderColor: colors.canvas,
  }), [colors.danger, colors.canvas]);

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
    isOfflineCached ||
    isOfflineError(browse.categoriesQuery.error) ||
    isOfflineError(browse.coursesQuery.error);

  

  const handleBookmarkPress = useCallback((course: Pick<PublicCatalogCourseSummary, 'id'>) => {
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
  }, [bookmarkLookup, setBookmarkMutation]);

  const handleOpenEnrolled = useCallback((entry: (typeof enrolledEntries)[number]) => {
    if (entry.progress.completedAt) {
      router.push(`/course/${entry.course.id}`);
      return;
    }
    if (entry.progress.lastLessonId) {
      router.push({ pathname: '/lesson/[id]', params: { id: entry.progress.lastLessonId, courseId: entry.course.id } });
      return;
    }
    router.push(`/course/${entry.course.id}`);
  }, [router]);

  const handleContinue = () => {
    if (!continueLearning) return;
    if (continueLearning.lessonId) {
      router.push({ pathname: '/lesson/[id]', params: { id: continueLearning.lessonId, courseId: continueLearning.courseId } });
    } else {
      router.push(`/course/${continueLearning.courseId}`);
    }
  };

  const isLoading = (browse.categoriesQuery.isLoading || browse.coursesQuery.isLoading) && !hasCachedHomeContent;
  const showHomeSkeleton = useDelayedLoading(isLoading);
  const primaryError = browse.categoriesQuery.error ?? browse.coursesQuery.error;
  const continueCardWidth = Math.min(
    312,
    Math.max(252, Math.round(viewportWidth * (isMediumOrLarger ? 0.42 : 0.78))),
  );
  const featuredCardWidth = isMediumOrLarger ? 264 : 232;
  const featuredCardMinHeight = isMediumOrLarger ? 264 : 244;
  const featuredCardStyle = useMemo(() => ({ width: featuredCardWidth, minHeight: featuredCardMinHeight }), [featuredCardWidth, featuredCardMinHeight]);
  const categoryCardWidth = isMediumOrLarger ? 152 : 138;
  const categoryCardHeight = Math.round(112 + Math.max(0, fontScale - 1) * 28);
  const categoryItemStyle = useMemo(() => ({ width: categoryCardWidth, height: categoryCardHeight }), [categoryCardWidth, categoryCardHeight]);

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
    [continueCardWidth, handleOpenEnrolled],
  );

  const renderCategoryItem = useCallback(
    ({ item }: { item: (typeof categories)[number] }) => (
      <View style={categoryItemStyle}>
        <CategoryCard
          title={item.name}
          onPress={() => router.push({ pathname: '/(tabs)/explore', params: { category: item.slug } })}
          testID={`home-category-${item.slug}`}
        />
      </View>
    ),
    [categoryItemStyle, router],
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
        bookmarked={Boolean(canAccessPersonalData && personalAccountId && !activePublicCatalogRepo && bookmarkLookup.has(item.id))}
        onPress={() => router.push(`/course/${activePublicCatalogRepo ? item.slug : item.id}`)}
        onBookmarkPress={canAccessPersonalData && personalAccountId && !activePublicCatalogRepo ? () => handleBookmarkPress(item) : undefined}
        style={featuredCardStyle}
        testID={`home-course-${item.id}`}
      />
    ),
    [canAccessPersonalData, personalAccountId, activePublicCatalogRepo, bookmarkLookup, featuredCardStyle, router, handleBookmarkPress],
  );

  const contentReveal = useContentRevealMotion({ active: !isLoading });

  // Header composition follows the adaptive navigation mode: phones carry the crest in the
  // header, while rail/sidebar layouts (>=600dp) already own the crest in the left navigation.
  const isCompactNarrow = viewportWidth < 360;
  const hasAccountChrome = canAccessPersonalData && Boolean(personalAccountId);
  const headerActionCount = (appUpdate?.hasPendingUpdate ? 1 : 0) + (hasAccountChrome ? 2 : 1);
  const showHeaderCrest = !isMediumOrLarger;
  const showBrandWordmark = !(isCompactNarrow && headerActionCount >= 3);
  const stackHeader =
    (fontScale >= 1.3 && viewportWidth < 480) || (fontScale > 1.1 && viewportWidth < 360);
  const stackGuestAuth = viewportWidth < 360 || fontScale >= 1.3;
  const compactBrandTitle = useMemo(
    () =>
      isCompactNarrow
        ? {
            fontSize: Math.round(TYPOGRAPHY_SCALE.sectionTitle.fontSize * 0.9 * fontScale * 10) / 10,
            lineHeight: Math.round(TYPOGRAPHY_SCALE.sectionTitle.lineHeight * 0.9 * fontScale * 10) / 10,
          }
        : null,
    [fontScale, isCompactNarrow],
  );

  return (
    <Screen
      scroll
      tabBarHeight={tabBarHeight}
      safeBottomInset={safeBottomInset}
      testID="tab-slot-home"
    >
      <Animated.View style={[styles.contentStack, contentReveal.animatedStyle]}>
      <View
        style={[
          styles.headerRow,
          isCompactNarrow && !stackHeader && styles.headerRowCompact,
          stackHeader && styles.headerStacked,
        ]}
      >
        <View style={styles.brandBlock}>
          {showHeaderCrest ? <BrandLogo size={38} /> : null}
          {showBrandWordmark ? (
            <Text
              variant="sectionTitle"
              numberOfLines={1}
              ellipsizeMode="tail"
              style={[
                styles.brandTitle,
                compactBrandTitle,
                { borderBottomColor: colors.accent.brandHighlight },
              ]}
            >
              BEUN Academy
            </Text>
          ) : null}
        </View>
        <View style={[styles.headerActions, stackHeader && styles.headerActionsStacked]}>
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
                accessible={false}
                style={[
                  styles.notificationDot,
                  notificationDotStyle,
                ]}
                testID="home-update-dot"
              />
            </View>
          ) : null}
          {hasAccountChrome && personalAccountId ? (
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
                  accessible={false}
                  style={[
                    styles.notificationDot,
                    { backgroundColor: colors.danger, borderColor: colors.canvas },
                  ]}
                  testID="home-notifications-unread-dot"
                />
              ) : null}
            </View>
          ) : null}
          {hasAccountChrome && personalAccountId ? (
            <UserAvatar
              accountId={personalAccountId}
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
        accessibilityRole="button"
        accessibilityLabel="Kurs ve konu ara"
        onPress={() => router.push('/(tabs)/search')}
        {...searchFocusRingProps}
        style={[styles.searchTrigger, getFocusRingStyle(colors.focus, searchFocused)]}
      >
        <View
          pointerEvents="none"
          accessible={false}
          aria-hidden
          importantForAccessibility="no-hide-descendants"
        >
          <SearchField
            editable={false}
            placeholder="Kurs veya konu ara..."
            value=""
          />
        </View>
      </Pressable>

      {showHomeSkeleton ? (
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
            {canShowContinueLearning && continueLearningOverride !== undefined && continueLearning ? (
              <ContinueCard
                courseTitle={continueLearning.courseTitle}
                lessonTitle={continueLearning.lessonTitle}
                categoryName={continueLearning.categoryName}
                progressPercent={continueLearning.progressPercent}
                ctaLabel={continueLearning.progressPercent > 0 ? 'Devam Et' : 'Başla'}
                onContinue={handleContinue}
                testID="home-continue-card"
              />
            ) : canShowContinueLearning && enrolledEntries.length > 0 ? (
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
            ) : isBootstrapping ? (
              <Skeleton height={96} testID="home-bootstrap-skeleton" />
            ) : !canShowContinueLearning ? (
              <Card elevated testID="home-guest-discovery" style={styles.learnerNotice}>
                <View style={styles.learnerNoticeRow}>
                  <View style={[styles.noticeIconBadge, { backgroundColor: colors.brand.soft }]}>
                    <Icon name="compass-outline" size={22} color={colors.brand.primary} />
                  </View>
                  <View style={styles.flex1}>
                    <Text variant="cardTitle" numberOfLines={2}>Öğrenmeye başlayın</Text>
                    <Text variant="bodySmall" tone="secondary" numberOfLines={3}>
                      Açık kursları keşfedin; ilerlemeniz hesabınıza bağlanır.
                    </Text>
                  </View>
                </View>
                <View style={styles.guestActions}>
                  <Button
                    label={TR_STRINGS.learning.exploreCourses}
                    variant="secondary"
                    size="md"
                    onPress={() => router.push('/(tabs)/explore')}
                    testID="home-guest-explore"
                  />
                  <View style={[styles.guestAuthRow, stackGuestAuth && styles.guestAuthRowStacked]}>
                    <View style={[styles.guestAuthCol, stackGuestAuth && styles.guestAuthColStacked]}>
                      <Button
                        label="Giriş Yap"
                        variant="primary"
                        size="md"
                        fullWidth
                        onPress={() => router.push('/(auth)/login')}
                        testID="home-guest-signin"
                      />
                    </View>
                    <View style={[styles.guestAuthCol, stackGuestAuth && styles.guestAuthColStacked]}>
                      <Button
                        label="Hesap Oluştur"
                        variant="secondary"
                        size="md"
                        fullWidth
                        onPress={() => router.push('/(auth)/register')}
                        testID="home-guest-register"
                      />
                    </View>
                  </View>
                </View>
              </Card>
            ) : (learnerQuery.isLoading || completedLearnerQuery.isLoading) && continueLearningOverride === undefined ? (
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
                accent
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
      </Animated.View>
    </Screen>
  );
}

function HomeSectionHeader({
  title,
  actionLabel,
  onAction,
  actionTestID,
  accent = false,
}: {
  readonly title: string;
  readonly actionLabel: string;
  readonly onAction: () => void;
  readonly actionTestID?: string;
  /** Marks the curated Featured section with the institutional red brand underline. */
  readonly accent?: boolean;
}) {
  const language = useLanguage();
  const { colors } = useTheme();
  const { focused, focusRingProps } = useFocusRing();

  return (
    <View style={styles.sectionHeading}>
      <View style={styles.sectionTitleBlock}>
        <Text
          variant="sectionTitle"
          style={
            accent
              ? { borderBottomWidth: BORDER_WIDTH.focus, borderBottomColor: colors.accent.brandHighlight }
              : undefined
          }
        >
          {title}
        </Text>
      </View>
      <Pressable
        testID={actionTestID}
        accessibilityRole="button"
        accessibilityLabel={`${translateText(actionLabel, language)}, ${translateText(title, language)}`}
        onPress={onAction}
        {...focusRingProps}
        style={({ pressed }) => [
          styles.sectionAction,
          pressed ? styles.sectionActionPressed : null,
          getFocusRingStyle(colors.focus, focused),
        ]}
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
  contentStack: {
    gap: LAYOUT_SPACING.sectionGap,
  },
  enrolledSection: {
    gap: LAYOUT_SPACING.sectionHeaderGap,
  },
  headerRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingTop: SPACING.md,
  },
  headerRowCompact: {
    gap: SPACING.sm,
  },
  headerStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: SPACING.sm,
  },
  brandBlock: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  brandTitle: {
    flexShrink: 1,
    minWidth: 0,
    borderBottomWidth: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerActionsStacked: { alignSelf: 'flex-end' },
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
  searchTrigger: {
    borderRadius: RADIUS.input,
  },
  section: {
    gap: LAYOUT_SPACING.sectionHeaderGap,
  },
  sectionHeading: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  sectionTitleBlock: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  sectionAction: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingLeft: SPACING.sm,
    borderRadius: RADIUS.control,
  },
  sectionActionPressed: {
    opacity: 0.72,
  },
  railContent: {
    gap: LAYOUT_SPACING.cardGap,
    paddingVertical: SPACING.sm,
  },
  learnerNotice: {
    gap: SPACING.md,
  },
  guestActions: {
    gap: SPACING.sm,
  },
  guestAuthRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  guestAuthRowStacked: {
    flexDirection: 'column',
  },
  guestAuthCol: {
    flex: 1,
    minWidth: 0,
  },
  guestAuthColStacked: {
    flex: 0,
    width: '100%',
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
