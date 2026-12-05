import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { AppError } from '@/contracts/errors';
import type { CourseSummary, UserId } from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { useBookmarks, useSetBookmark } from '@/features/bookmarks/hooks/useBookmarks';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { useCategories, useCourses } from '@/features/courses/hooks/useCatalog';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { TR_STRINGS } from '@/localization';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Header,
  IconButton,
  OfflineBanner,
  Screen,
  Skeleton,
  Snackbar,
} from '@/design-system/primitives';
import { CourseCard } from '@/design-system/learning';
import { SPACING } from '@/design-system/tokens';
import {
  buildBookmarkLookup,
  createUiOperationId,
  DIFFICULTY_LABELS,
  getDefaultBookmarkRepo,
  getDefaultCatalogRepo,
  isOfflineError,
} from './catalogUiHelpers';
import { FilterBottomSheet, type CatalogFilterState } from './FilterBottomSheet';

export interface CategoryDetailScreenProps {
  categoryId: string;
  catalogRepo?: SupabaseCatalogRepository;
  publicCatalogRepo?: PublicCatalogRepository;
  bookmarkRepo?: SupabaseBookmarkRepository;
  accountIdOverride?: UserId | null;
  isOffline?: boolean;
  pendingSyncCount?: number;
}

const DEFAULT_FILTERS: CatalogFilterState = {
  difficulty: undefined,
  sort: 'newest',
};

function RemoteCategoryDetailScreen({
  categoryId,
  catalogRepo,
  bookmarkRepo,
  accountIdOverride,
  isOffline = false,
  pendingSyncCount = 0,
}: CategoryDetailScreenProps) {
  const router = useRouter();
  const { columns } = useWindowSizeClass();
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

  const [filters, setFilters] = useState<CatalogFilterState>(DEFAULT_FILTERS);
  const [extraItems, setExtraItems] = useState<readonly CourseSummary[]>([]);
  const [extraCursor, setExtraCursor] = useState<string | null | undefined>(undefined);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  const categoriesQuery = useCategories(resolvedCatalogRepo, accountId);
  const coursesQuery = useCourses(resolvedCatalogRepo, accountId, {
    category: categoryId,
    difficulty: filters.difficulty,
    sort: filters.sort,
    limit: 12,
  });
  const bookmarksQuery = useBookmarks(resolvedBookmarkRepo, accountId);
  const setBookmarkMutation = useSetBookmark(resolvedBookmarkRepo, accountId);

  const displayedItems = useMemo(() => {
    const firstPage = coursesQuery.data?.items ?? [];
    if (extraItems.length === 0) return firstPage;
    const seen = new Set(firstPage.map((item) => item.id));
    return [...firstPage, ...extraItems.filter((item) => !seen.has(item.id))];
  }, [coursesQuery.data?.items, extraItems]);

  const activeNextCursor =
    extraCursor !== undefined ? extraCursor : (coursesQuery.data?.nextCursor ?? null);
  const hasMorePages = Boolean(activeNextCursor) && (extraCursor !== undefined || Boolean(coursesQuery.data?.hasMore));

  const handleLoadMore = async () => {
    if (!activeNextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const res = await resolvedCatalogRepo.listCourses({
        category: categoryId,
        difficulty: filters.difficulty,
        sort: filters.sort,
        cursor: activeNextCursor,
        limit: 12,
      });
      if (res.ok) {
        setExtraItems((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...res.data.items.filter((item) => !seen.has(item.id))];
        });
        setExtraCursor(res.data.hasMore ? res.data.nextCursor : null);
      } else {
        setSnackbarMessage(res.error.safeMessage || TR_STRINGS.common.errorFallback);
      }
    } finally {
      setIsLoadingMore(false);
    }
  };

  const category = useMemo(
    () => (categoriesQuery.data ?? []).find((c) => c.id === categoryId || c.slug === categoryId),
    [categoriesQuery.data, categoryId],
  );

  const bookmarkLookup = useMemo(
    () => buildBookmarkLookup(bookmarksQuery.data),
    [bookmarksQuery.data],
  );

  const numColumns = viewMode === 'grid' ? columns : 1;
  const showOfflineBanner =
    isOffline || Boolean(session?.isOfflineCached) || isOfflineError(coursesQuery.error);

  const handleBookmarkPress = (course: CourseSummary) => {
    const existing = bookmarkLookup.get(course.id);
    setBookmarkMutation.mutate(
      {
        itemType: 'course',
        itemId: course.id,
        desiredState: !existing,
        expectedRevision: existing?.revision ?? 0,
        operationId: createUiOperationId('cat-bookmark'),
      },
      {
        onError: (err) => {
          setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
        },
      },
    );
  };

  const renderHeader = () => (
    <View style={styles.headerBlock}>
      <Header
        title={category?.name ?? 'Kategori'}
        subtitle={category?.description ?? undefined}
        showBack
        onBack={() => router.back()}
        rightSlot={
          <>
            <IconButton
              name={viewMode === 'grid' ? 'list-outline' : 'grid-outline'}
              accessibilityLabel={viewMode === 'grid' ? 'Liste görünümü' : 'Izgara görünümü'}
              onPress={() => setViewMode((prev) => (prev === 'grid' ? 'list' : 'grid'))}
              testID="category-view-toggle"
            />
            <IconButton
              name="options-outline"
              accessibilityLabel="Filtrele"
              selected={Boolean(filters.difficulty) || filters.sort !== 'newest'}
              onPress={() => setFilterSheetVisible(true)}
              testID="category-filter-button"
            />
          </>
        }
      />
      <OfflineBanner visible={showOfflineBanner} testID="category-offline-banner" />
      {pendingSyncCount > 0 ? (
        <Badge
          label={TR_STRINGS.common.storedSyncPending}
          tone="warning"
          icon="time-outline"
        />
      ) : null}
      {filters.difficulty ? (
        <Badge label={DIFFICULTY_LABELS[filters.difficulty]} tone="accent" />
      ) : null}
    </View>
  );

  return (
    <Screen scroll={false} testID="category-detail-screen">
      {coursesQuery.isLoading && displayedItems.length === 0 ? (
        <View style={styles.stateWrap}>
          {renderHeader()}
          <Skeleton height={92} />
          <Skeleton height={92} />
        </View>
      ) : coursesQuery.error && displayedItems.length === 0 ? (
        <View style={styles.stateWrap}>
          {renderHeader()}
          <ErrorState
            message={coursesQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
            onRetry={() => {
              void coursesQuery.refetch();
            }}
            testID="category-error-state"
          />
        </View>
      ) : (
        <FlatList
          key={`cat-${viewMode}-${numColumns}`}
          data={displayedItems}
          numColumns={numColumns}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderHeader}
          columnWrapperStyle={numColumns > 1 ? styles.columnGap : undefined}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <View style={numColumns > 1 ? styles.gridItem : undefined}>
              <CourseCard
              courseId={item.id}
                variant={viewMode}
                title={item.title}
                categoryName={item.category?.name}
                coverUrl={item.coverUrl}
                lessonCount={item.lessonCount}
                estimatedMinutes={item.estimatedMinutes}
                bookmarked={bookmarkLookup.has(item.id)}
                onPress={() => router.push(`/course/${item.id}`)}
                onBookmarkPress={() => handleBookmarkPress(item)}
                testID={`category-course-${item.id}`}
              />
            </View>
          )}
          ListEmptyComponent={
            <EmptyState
              title="Bu kategoride kurs bulunamadı"
              description="Filtreleri temizleyebilir veya diğer kategorilere göz atabilirsiniz."
              icon="folder-open-outline"
              actionLabel={
                filters.difficulty ? 'Filtreleri Temizle' : TR_STRINGS.learning.exploreCourses
              }
              onAction={() => {
                if (filters.difficulty) {
                  setFilters(DEFAULT_FILTERS);
                  setExtraItems([]);
                  setExtraCursor(undefined);
                } else {
                  router.push('/(tabs)/explore');
                }
              }}
              testID="category-empty-state"
            />
          }
          ListFooterComponent={
            hasMorePages ? (
              <Button
                label="Daha fazla yükle"
                variant="secondary"
                loading={isLoadingMore}
                onPress={() => {
                  void handleLoadMore();
                }}
                testID="category-load-more"
              />
            ) : undefined
          }
        />
      )}

      <FilterBottomSheet
        visible={filterSheetVisible}
        value={filters}
        onApply={(next) => {
          setFilters(next);
          setExtraItems([]);
          setExtraCursor(undefined);
        }}
        onClear={() => {
          setFilters(DEFAULT_FILTERS);
          setExtraItems([]);
          setExtraCursor(undefined);
        }}
        onClose={() => setFilterSheetVisible(false)}
        testID="category-filter-sheet"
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

function LocalCategoryDetailScreen({ categoryId, repo }: { categoryId: string; repo: PublicCatalogRepository }) {
  const router = useRouter();
  const { columns } = useWindowSizeClass();
  const [filters, setFilters] = useState<CatalogFilterState>(DEFAULT_FILTERS);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const categories = useQuery({ queryKey: ['catalog-browse', 'public', 'categories'], queryFn: async () => {
    const result = await repo.listCategories(); if (!result.ok) throw result.error; return result.data;
  } });
  const courses = useInfiniteQuery({
    queryKey: ['catalog-browse', 'public', 'category', categoryId, filters.difficulty, filters.sort],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const result = await repo.listCourses({ category: categoryId, difficulty: filters.difficulty,
        sort: filters.sort, limit: 12, ...(pageParam ? { cursor: pageParam } : {}) });
      if (!result.ok) throw result.error; return result.data;
    },
    getNextPageParam: (page) => page.hasMore ? page.nextCursor : null,
  });
  const numColumns = viewMode === 'grid' ? columns : 1;
  const items = courses.data?.pages.flatMap((page) => page.items) ?? [];
  const category = categories.data?.find((item) => item.slug === categoryId);
  return (
    <Screen scroll={false} testID="category-detail-screen">
      <View style={styles.headerBlock}>
        <Header title={category?.name ?? 'Kategori'} showBack onBack={() => router.back()} rightSlot={<>
          <IconButton name={viewMode === 'grid' ? 'list-outline' : 'grid-outline'} accessibilityLabel={viewMode === 'grid' ? 'Liste görünümü' : 'Izgara görünümü'} onPress={() => setViewMode((value) => value === 'grid' ? 'list' : 'grid')} />
          <IconButton name="options-outline" accessibilityLabel="Filtrele" onPress={() => setFilterSheetVisible(true)} />
        </>} />
        {filters.difficulty ? <Badge label={DIFFICULTY_LABELS[filters.difficulty]} tone="accent" /> : null}
      </View>
      {courses.isLoading ? <Skeleton height={92} /> : courses.isError ? (
        <ErrorState message={courses.error instanceof AppError ? courses.error.safeMessage : TR_STRINGS.common.errorFallback} onRetry={() => void courses.refetch()} />
      ) : <FlatList key={`local-category-${numColumns}`} data={items} numColumns={numColumns}
        keyExtractor={(item) => item.id} columnWrapperStyle={numColumns > 1 ? styles.columnGap : undefined}
        contentContainerStyle={styles.listContent} renderItem={({ item }) => <View style={numColumns > 1 ? styles.gridItem : undefined}>
          <CourseCard courseId={item.id} variant={viewMode} title={item.title} categoryName={item.category?.name} categorySlug={item.category?.slug}
            difficultyLabel={DIFFICULTY_LABELS[item.difficulty]} coverUrl={item.coverUrl} estimatedMinutes={item.estimatedMinutes}
            onPress={() => router.push(`/course/${item.slug}`)} testID={`category-course-${item.id}`} />
        </View>}
        ListEmptyComponent={<EmptyState title="Bu kategoride kurs bulunamadı" icon="folder-open-outline" />}
        ListFooterComponent={courses.hasNextPage ? <Button label="Daha fazla yükle" variant="secondary" loading={courses.isFetchingNextPage} onPress={() => void courses.fetchNextPage()} /> : undefined} />}
      <FilterBottomSheet visible={filterSheetVisible} value={filters} onApply={setFilters}
        onClear={() => setFilters(DEFAULT_FILTERS)} onClose={() => setFilterSheetVisible(false)} />
    </Screen>
  );
}

export function CategoryDetailScreen(props: CategoryDetailScreenProps) {
  const services = useOptionalAppServices();
  const publicRepo = props.publicCatalogRepo ?? services?.publicCatalog ?? null;
  return publicRepo ? <LocalCategoryDetailScreen key={props.categoryId} categoryId={props.categoryId} repo={publicRepo} /> : <RemoteCategoryDetailScreen {...props} />;
}

const styles = StyleSheet.create({
  headerBlock: {
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  stateWrap: {
    flex: 1,
    gap: SPACING.md,
  },
  listContent: {
    gap: SPACING.md,
    paddingBottom: SPACING.xxxl,
  },
  columnGap: {
    gap: SPACING.md,
  },
  gridItem: {
    flex: 1,
  },
});
