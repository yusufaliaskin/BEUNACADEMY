import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { BookmarkItem, CourseListQuery, CourseSummary, UserId } from '@/contracts/models';
import type { PublicCatalogCourseSummary } from '@/features/courses/data/publicCatalogRepository';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { useBookmarks, useSetBookmark } from '@/features/bookmarks/hooks/useBookmarks';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { useCourses } from '@/features/courses/hooks/useCatalog';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { useTabBarInset } from '@/design-system/navigation';
import { useMeasuredGridColumns, useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  OfflineBanner,
  Screen,
  Skeleton,
  Snackbar,
  Text,
} from '@/design-system/primitives';
import { CourseCard } from '@/design-system/learning';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { StaggeredListEntrance } from '@/design-system/motion';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import {
  createUiOperationId,
  getDefaultBookmarkRepo,
  getDefaultCatalogRepo,
  isOfflineError,
} from '@/features/discovery/ui/catalogUiHelpers';

export interface SavedScreenProps {
  catalogRepo?: SupabaseCatalogRepository;
  bookmarkRepo?: SupabaseBookmarkRepository;
  accountIdOverride?: UserId | null;
  isOffline?: boolean;
}

interface SavedDisplayItem {
  readonly bookmark: BookmarkItem;
  readonly course: CourseSummary | null;
}

type SavedGridCell =
  | { readonly kind: 'item'; readonly item: SavedDisplayItem }
  | { readonly kind: 'spacer'; readonly id: string };

function savedCourseFromPublic(item: PublicCatalogCourseSummary): CourseSummary {
  return {
    id: item.id,
    slug: item.slug,
    categoryId: item.category?.slug ?? null,
    category: item.category ? { id: item.category.slug, slug: item.category.slug, name: item.category.name, accent: '' } : null,
    title: item.title,
    subtitle: item.subtitle,
    description: item.description,
    coverKey: item.coverKey,
    coverUrl: item.coverUrl ?? null,
    difficulty: item.difficulty,
    language: item.language,
    estimatedMinutes: item.estimatedMinutes,
    skills: [],
    published: true,
    contentVersion: 1,
    moduleCount: null,
    lessonCount: null,
    createdAt: '1970-01-01T00:00:00.000Z' as CourseSummary['createdAt'],
    updatedAt: '1970-01-01T00:00:00.000Z' as CourseSummary['updatedAt'],
  };
}

export function SavedScreen({
  catalogRepo,
  bookmarkRepo,
  accountIdOverride,
  isOffline = false,
}: SavedScreenProps) {
  const router = useRouter();
  const { colors, fontScale } = useTheme();
  const { accountId: scopedAccountId, isBootstrapping, canAccessPersonalData, isOfflineCached } =
    usePersonalAccountScope(accountIdOverride);
  const accountId = canAccessPersonalData ? scopedAccountId : null;
  const accountRef = useRef(accountId);
  useLayoutEffect(() => { accountRef.current = accountId; }, [accountId]);
  const { scrollBottomPadding } = useTabBarInset();
  const metrics = useWindowSizeClass();
  const { columns: numColumns, onLayout: onContentLayout } = useMeasuredGridColumns(
    metrics.isCompact ? 1 : metrics.isExpandedOrLarger ? 3 : 2,
    fontScale,
  );

  const appServices = useOptionalAppServices();
  const localCatalog = appServices?.publicCatalog ?? null;
  const resolvedCatalogRepo = useMemo(() => {
    if (localCatalog) {
      return {
        listCourses: async (query: CourseListQuery) => {
          const result = await localCatalog.listCourses(query);
          return result.ok
            ? { ok: true as const, data: { ...result.data, items: result.data.items.map(savedCourseFromPublic) } }
            : result;
        },
      } as unknown as SupabaseCatalogRepository;
    }
    return catalogRepo ?? appServices?.catalog ?? getDefaultCatalogRepo();
  }, [catalogRepo, appServices, localCatalog]);
  const resolvedBookmarkRepo = useMemo(
    () => bookmarkRepo ?? appServices?.bookmarks ?? getDefaultBookmarkRepo(),
    [bookmarkRepo, appServices],
  );

  const bookmarksQuery = useBookmarks(resolvedBookmarkRepo, accountId);
  const coursesQuery = useCourses(resolvedCatalogRepo, accountId, { limit: 50 }, canAccessPersonalData && Boolean(accountId));
  const setBookmarkMutation = useSetBookmark(resolvedBookmarkRepo, accountId);

  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const showSavedSkeleton = useDelayedLoading(bookmarksQuery.isLoading);

  const courseById = useMemo(() => {
    const map = new Map<string, CourseSummary>();
    for (const c of coursesQuery.data?.items ?? []) {
      map.set(c.id, c);
    }
    return map;
  }, [coursesQuery.data]);

  const savedItems: readonly SavedDisplayItem[] = useMemo(() => {
    return (bookmarksQuery.data ?? [])
      .filter((b) => b.bookmarked)
      .map((bookmark) => ({
        bookmark,
        course: bookmark.itemType === 'course' ? (courseById.get(bookmark.itemId) ?? null) : null,
      }));
  }, [bookmarksQuery.data, courseById]);

  const savedGridData: readonly SavedGridCell[] = useMemo(() => {
    const cells: SavedGridCell[] = savedItems.map((item) => ({ kind: 'item', item }));
    if (numColumns > 1 && cells.length > 0) {
      const rem = cells.length % numColumns;
      if (rem !== 0) {
        for (let i = 0; i < numColumns - rem; i += 1) {
          cells.push({ kind: 'spacer', id: `spacer-${i}` });
        }
      }
    }
    return cells;
  }, [savedItems, numColumns]);

  const showOfflineBanner = canAccessPersonalData && (
    isOffline ||
    isOfflineCached ||
    isOfflineError(bookmarksQuery.error) ||
    isOfflineError(coursesQuery.error)
  );

  const handleRemoveBookmark = (item: SavedDisplayItem) => {
    setBookmarkMutation.mutate(
      {
        itemType: item.bookmark.itemType,
        itemId: item.bookmark.itemId,
        desiredState: false,
        expectedRevision: item.bookmark.revision,
        operationId: createUiOperationId('saved-remove'),
      },
      {
        onError: (err) => {
          setSnackbarMessage(
            err.safeMessage || 'Kayıt kaldırılamadı. Tekrar deneyin.',
          );
        },
      },
    );
  };

  const savedKeyExtractor = useCallback(
    (cell: SavedGridCell) => (cell.kind === 'item' ? cell.item.bookmark.id : cell.id),
    [],
  );

  const renderSavedItem = useCallback(
    ({ item: cell, index }: { item: SavedGridCell; index: number }) => {
      if (cell.kind === 'spacer') {
        return (
          <View
            style={styles.gridCell}
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          />
        );
      }
      const item = cell.item;
      return (
        <StaggeredListEntrance index={index} style={numColumns > 1 ? styles.gridCell : undefined}>
          <CourseCard
            courseId={item.course?.id ?? item.bookmark.itemId}
            variant={numColumns > 1 ? 'grid' : 'list'}
            title={item.course?.title ?? item.bookmark.itemId}
            categoryName={item.course?.category?.name}
            coverUrl={item.course?.coverUrl}
            lessonCount={item.course?.lessonCount}
            estimatedMinutes={item.course?.estimatedMinutes}
            bookmarked={true}
            onPress={() => {
              if (item.bookmark.itemType === 'lesson') {
                if (!accountId) { setSnackbarMessage('Dersi açmak için oturum açın.'); return; }
                void resolvedCatalogRepo.resolveLessonCourse(accountId, item.bookmark.itemId).then((result) => {
                  if (accountRef.current !== accountId) return;
                  if (!result.ok) { setSnackbarMessage(result.error.safeMessage); return; }
                  router.push({ pathname: '/lesson/[id]', params: { id: item.bookmark.itemId, courseId: result.data } });
                }).catch(() => setSnackbarMessage('Ders açılamadı.'));
              } else {
                router.push(`/course/${item.bookmark.itemId}`);
              }
            }}
            onBookmarkPress={() => handleRemoveBookmark(item)}
            testID={`saved-item-${item.bookmark.itemId}`}
          />
        </StaggeredListEntrance>
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [numColumns, accountId, resolvedCatalogRepo, router],
  );

  return (
    <Screen
      scroll={false}
      bottomInset="none"
      testID="tab-slot-saved"
    >
      <View style={styles.headerBlock}>
        <Header title="Kaydedilenler" />
        <OfflineBanner visible={showOfflineBanner} testID="saved-offline-banner" />
      </View>

      {isBootstrapping ? (
        <View style={styles.skeletonList} testID="saved-loading-skeleton">
          <Skeleton height={88} />
          <Skeleton height={88} />
        </View>
      ) : !canAccessPersonalData || !accountId ? (
        <ScrollView
          contentContainerStyle={[styles.guestWrap, { paddingBottom: scrollBottomPadding }]}
          keyboardShouldPersistTaps="handled"
          testID="saved-guest-state"
        >
          <Card style={styles.guestCard}>
            <View style={[styles.guestIconBadge, { backgroundColor: colors.brand.soft }]}>
              <Icon name="bookmark-outline" size={28} color={colors.brand.primary} />
            </View>
            <Text variant="sectionTitle" align="center">Devam etmek için giriş yapın</Text>
            <Text variant="body" tone="secondary" align="center">
              Kaydettiğiniz kursları görmek ve listenizi hesabınızda tutmak için giriş yapın.
            </Text>
            <View style={styles.guestActions}>
              <Button
                label="Giriş Yap"
                variant="primary"
                size="lg"
                fullWidth
                onPress={() => router.push('/(auth)/login')}
                testID="saved-guest-signin"
              />
              <Button
                label="Hesap Oluştur"
                variant="secondary"
                size="lg"
                fullWidth
                onPress={() => router.push('/(auth)/register')}
                testID="saved-guest-register"
              />
              <Button
                label={TR_STRINGS.learning.exploreCourses}
                variant="ghost"
                size="md"
                fullWidth
                onPress={() => router.push('/(tabs)/explore')}
                testID="saved-guest-explore"
              />
            </View>
          </Card>
        </ScrollView>
      ) : showSavedSkeleton ? (
        <View style={styles.skeletonList} testID="saved-loading-skeleton">
          <Skeleton height={88} />
          <Skeleton height={88} />
        </View>
      ) : bookmarksQuery.error ? (
        <ErrorState
          message={bookmarksQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => {
            void bookmarksQuery.refetch();
          }}
          testID="saved-error-state"
        />
      ) : (
      <View style={styles.listContentWrap} onLayout={onContentLayout}>
        <FlatList
          key={`saved-cols-${numColumns}`}
          data={savedGridData}
          numColumns={numColumns}
          keyExtractor={savedKeyExtractor}
          columnWrapperStyle={numColumns > 1 ? styles.columnRow : undefined}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: scrollBottomPadding },
          ]}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          renderItem={renderSavedItem}
          ListEmptyComponent={
            <EmptyState
              title="Kaydedilen kurs yok"
              description="İlginizi çeken kursları kaydederek daha sonra kolayca ulaşabilirsiniz."
              icon="bookmark-outline"
              actionLabel={TR_STRINGS.learning.exploreCourses}
              onAction={() => router.push('/(tabs)/explore')}
              testID="saved-empty-state"
            />
          }
        />
      </View>
      )}

      <Snackbar
        visible={Boolean(snackbarMessage)}
        message={snackbarMessage ?? ''}
        tone="danger"
        actionLabel={TR_STRINGS.common.close}
        onAction={() => setSnackbarMessage(null)}
        testID="saved-snackbar"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerBlock: {
    gap: SPACING.md,
  },
  skeletonList: {
    gap: SPACING.md,
  },
  columnRow: {
    gap: SPACING.md,
  },
  gridCell: {
    flex: 1,
    minWidth: 0,
  },
  listContentWrap: {
    flex: 1,
  },
  listContent: {
    gap: SPACING.md,
    flexGrow: 1,
  },
  guestWrap: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  guestCard: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.xl,
  },
  guestIconBadge: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestActions: {
    alignSelf: 'stretch',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
});
