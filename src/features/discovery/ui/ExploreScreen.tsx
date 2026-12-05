import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import type { UserId } from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { useBookmarks, useSetBookmark } from '@/features/bookmarks/hooks/useBookmarks';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogCourseSummary, PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { useCatalogBrowse } from '@/features/courses/hooks/useCatalogBrowse';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { TR_STRINGS } from '@/localization';
import { useTabBarInset } from '@/design-system/navigation';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Header,
  IconButton,
  OfflineBanner,
  Screen,
  Skeleton,
  Snackbar,
  Text,
  BottomSheet,
} from '@/design-system/primitives';
import { CourseCard } from '@/design-system/learning';
import { SPACING, getHorizontalPadding } from '@/design-system/tokens';
import {
  buildBookmarkLookup,
  createUiOperationId,
  DIFFICULTY_LABELS,
  getDefaultBookmarkRepo,
  getDefaultCatalogRepo,
  isOfflineError,
  SORT_LABELS,
} from './catalogUiHelpers';
import { FilterBottomSheet, type CatalogFilterState } from './FilterBottomSheet';

export interface ExploreScreenProps {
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

export function ExploreScreen({
  catalogRepo,
  publicCatalogRepo,
  bookmarkRepo,
  accountIdOverride,
  isOffline = false,
  pendingSyncCount = 0,
}: ExploreScreenProps) {
  const router = useRouter();
  const routeParams = useLocalSearchParams<{ category?: string | string[]; difficulty?: string | string[]; sort?: string | string[] }>();
  const pickParam = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const routeCategory = pickParam(routeParams.category);
  const routeDifficultyRaw = pickParam(routeParams.difficulty);
  const routeSortRaw = pickParam(routeParams.sort);
  const routeDifficulty = routeDifficultyRaw === 'beginner' || routeDifficultyRaw === 'intermediate' || routeDifficultyRaw === 'advanced' ? routeDifficultyRaw : undefined;
  const routeSort = routeSortRaw === 'newest' || routeSortRaw === 'duration' || routeSortRaw === 'title' ? routeSortRaw : undefined;
  const { columns, width } = useWindowSizeClass();
  const { session } = useAuthGate();
  const online = useOnlineStatus();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);
  const { tabBarHeight, safeBottomInset, scrollBottomPadding } = useTabBarInset();

  const appServices = useOptionalAppServices();
  const resolvedCatalogRepo = useMemo(
    () => catalogRepo ?? appServices?.catalog ?? getDefaultCatalogRepo(),
    [catalogRepo, appServices],
  );
  const activePublicCatalogRepo = publicCatalogRepo ?? appServices?.publicCatalog ?? null;
  const resolvedBookmarkRepo = useMemo(
    () => bookmarkRepo ?? appServices?.bookmarks ?? getDefaultBookmarkRepo(),
    [bookmarkRepo, appServices],
  );

  const [filters, setFilters] = useState<CatalogFilterState>(() => ({
    ...DEFAULT_FILTERS,
    category: routeCategory,
    difficulty: routeDifficulty,
    sort: routeSort ?? DEFAULT_FILTERS.sort,
  }));
  const routeStateKey = `${routeCategory ?? ''}|${routeDifficulty ?? ''}|${routeSort ?? ''}`;
  const lastRouteStateKeyRef = useRef(routeStateKey);
  useEffect(() => {
    if (lastRouteStateKeyRef.current === routeStateKey) return;
    lastRouteStateKeyRef.current = routeStateKey;
    setFilters((prev) => ({
      ...prev,
      category: routeCategory,
      difficulty: routeDifficulty,
      sort: routeSort ?? DEFAULT_FILTERS.sort,
    }));
  }, [routeCategory, routeDifficulty, routeSort, routeStateKey]);

  const syncFiltersToUrl = (next: CatalogFilterState) => {
    lastRouteStateKeyRef.current = `${next.category ?? ''}|${next.difficulty ?? ''}|${next.sort}`;
    router.setParams({
      category: next.category,
      difficulty: next.difficulty,
      sort: next.sort === DEFAULT_FILTERS.sort ? undefined : next.sort,
    } as never);
  };
  const selectedCategoryId = filters.category;
  const [extraItemsPage, setExtraItemsPage] = useState<{
    readonly scope: string;
    readonly items: readonly PublicCatalogCourseSummary[];
  } | null>(null);
  const [extraCursorPage, setExtraCursorPage] = useState<{
    readonly scope: string;
    readonly cursor: string | null;
  } | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => (Dimensions.get('window').width < 600 ? 'list' : 'grid'));
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [sortSheetVisible, setSortSheetVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const paginationScope = [accountId ?? 'public', activePublicCatalogRepo ? 'public' : 'fallback', selectedCategoryId ?? '', filters.difficulty ?? '', filters.sort].join(':');
  const paginationScopeRef = useRef(paginationScope);
  const paginationRequestId = useRef(0);
  useEffect(() => {
    paginationScopeRef.current = paginationScope;
    paginationRequestId.current += 1;
  }, [paginationScope]);
  const extraItems = useMemo(
    () => extraItemsPage?.scope === paginationScope ? extraItemsPage.items : [],
    [extraItemsPage, paginationScope],
  );
  const extraCursor = extraCursorPage?.scope === paginationScope ? extraCursorPage.cursor : undefined;
  const [loadingScope, setLoadingScope] = useState<string | null>(null);
  const isLoadingMore = loadingScope === paginationScope;

  const browse = useCatalogBrowse(
    activePublicCatalogRepo,
    resolvedCatalogRepo,
    {
      category: selectedCategoryId,
      difficulty: filters.difficulty,
      sort: filters.sort,
      limit: 12,
    },
    true,
    accountId,
  );
  const bookmarksQuery = useBookmarks(resolvedBookmarkRepo, accountId);
  const setBookmarkMutation = useSetBookmark(resolvedBookmarkRepo, accountId);

  const displayedItems = useMemo(() => {
    const firstPage = browse.coursesQuery.data?.items ?? [];
    if (extraItems.length === 0) return firstPage;
    const seen = new Set(firstPage.map((item) => item.id));
    return [...firstPage, ...extraItems.filter((item) => !seen.has(item.id))];
  }, [browse.coursesQuery.data?.items, extraItems]);

  const activeNextCursor =
    extraCursor !== undefined ? extraCursor : (browse.coursesQuery.data?.nextCursor ?? null);
  const hasMorePages = Boolean(activeNextCursor) && (extraCursor !== undefined || Boolean(browse.coursesQuery.data?.hasMore));

  const bookmarkLookup = useMemo(
    () => buildBookmarkLookup(bookmarksQuery.data),
    [bookmarksQuery.data],
  );

  const categories = browse.categoriesQuery.data ?? [];
  const numColumns = viewMode === 'grid' ? columns : 1;
  const activeFilterCount = [selectedCategoryId, filters.difficulty, filters.sort !== 'newest' ? filters.sort : null].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0;

  const showOfflineBanner = !online
    ? displayedItems.length > 0
    : isOffline ||
      Boolean(session?.isOfflineCached) ||
      isOfflineError(browse.coursesQuery.error) ||
      isOfflineError(browse.categoriesQuery.error);

  const handleSelectCategory = (categoryId: string | undefined) => {
    paginationRequestId.current += 1;
    const next = { ...filters, category: categoryId };
    setFilters(next);
    syncFiltersToUrl(next);
  };

  const handleApplyFilters = (next: CatalogFilterState) => {
    paginationRequestId.current += 1;
    setFilters(next);
    syncFiltersToUrl(next);
  };

  const handleClearFilters = () => {
    paginationRequestId.current += 1;
    setFilters(DEFAULT_FILTERS);
    syncFiltersToUrl(DEFAULT_FILTERS);
  };

  const handleLoadMore = async () => {
    if (!activeNextCursor || isLoadingMore) return;
    const requestId = paginationRequestId.current;
    const requestScope = paginationScope;
    setLoadingScope(requestScope);
    try {
      const res = await browse.listCourses({
        category: selectedCategoryId,
        difficulty: filters.difficulty,
        sort: filters.sort,
        cursor: activeNextCursor,
        limit: 12,
      });
      if (res.ok && requestId === paginationRequestId.current && paginationScopeRef.current === requestScope) {
        setExtraItemsPage((prev) => {
          const current = prev?.scope === requestScope ? prev.items : [];
          const seen = new Set(current.map((item) => item.id));
          return { scope: requestScope, items: [...current, ...res.data.items.filter((item) => !seen.has(item.id))] };
        });
        setExtraCursorPage({ scope: requestScope, cursor: res.data.hasMore ? res.data.nextCursor : null });
      } else if (!res.ok && requestId === paginationRequestId.current && paginationScopeRef.current === requestScope) {
        setSnackbarMessage(res.error.safeMessage || TR_STRINGS.common.errorFallback);
      }
    } finally {
      if (requestId === paginationRequestId.current) setLoadingScope(null);
    }
  };

  const handleBookmarkPress = (course: Pick<PublicCatalogCourseSummary, 'id'>) => {
    const existing = bookmarkLookup.get(course.id);
    setBookmarkMutation.mutate(
      {
        itemType: 'course',
        itemId: course.id,
        desiredState: !existing,
        expectedRevision: existing?.revision ?? 0,
        operationId: createUiOperationId('explore-bookmark'),
      },
      {
        onError: (err) => {
          setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
        },
      },
    );
  };

  const renderHeaderControls = () => (
    <View style={styles.controlsBlock}>
      <Header
        title="Keşfet"
        rightSlot={
          <>
            <IconButton
              name={viewMode === 'grid' ? 'list-outline' : 'grid-outline'}
              accessibilityLabel={viewMode === 'grid' ? 'Liste görünümü' : 'Izgara görünümü'}
              onPress={() => setViewMode((prev) => (prev === 'grid' ? 'list' : 'grid'))}
              testID="explore-view-toggle"
            />
            <IconButton
              name="swap-vertical-outline"
              accessibilityLabel="Sırala"
              selected={filters.sort !== DEFAULT_FILTERS.sort}
              onPress={() => setSortSheetVisible(true)}
              testID="explore-sort-button"
            />
            <View style={styles.filterWrap}>
              <IconButton
                name="options-outline"
                accessibilityLabel={hasActiveFilters ? `Filtrele, ${activeFilterCount} etkin filtre` : 'Filtrele'}
                selected={hasActiveFilters}
                onPress={() => setFilterSheetVisible(true)}
                testID="explore-filter-button"
              />
              {hasActiveFilters ? (
                <View style={styles.filterCount} testID="explore-filter-count">
                  <Text variant="caption" style={styles.filterCountText}>{activeFilterCount}</Text>
                </View>
              ) : null}
            </View>
          </>
        }
      />

      <OfflineBanner visible={showOfflineBanner} testID="explore-offline-banner" />

      {appServices?.learningPaths ? (
        <Card style={styles.pathsCard} testID="explore-learning-paths-entry">
          <View style={styles.pathsCopy}>
            <Text variant="cardTitle">Öğrenme Yolları</Text>
            <Text variant="caption" tone="secondary">
              Kursları sıralı bir yolculuğa dönüştürün.
            </Text>
          </View>
          <Button
            label="Yolları Gör"
            variant="secondary"
            size="md"
            onPress={() => router.push('/learning-paths' as never)}
            testID="explore-learning-paths-button"
          />
        </Card>
      ) : null}

      {pendingSyncCount > 0 ? (
        <Badge
          label={TR_STRINGS.common.storedSyncPending}
          tone="warning"
          icon="time-outline"
          testID="explore-pending-badge"
        />
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.chipsRow, { paddingRight: getHorizontalPadding(width) }]}
      >
        <Chip
          label="Tümü"
          selected={selectedCategoryId === undefined}
          onPress={() => handleSelectCategory(undefined)}
          testID="explore-cat-all"
        />
        {categories.map((cat) => (
          <Chip
            key={cat.slug}
            label={cat.name}
            selected={selectedCategoryId === cat.slug}
            onPress={() => handleSelectCategory(cat.slug)}
            testID={`explore-cat-${cat.slug}`}
          />
        ))}
      </ScrollView>

      {browse.categoriesQuery.error ? (
        <ErrorState
          message={browse.categoriesQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => void browse.categoriesQuery.refetch()}
          testID="explore-categories-error"
        />
      ) : null}

      {filters.difficulty || filters.sort !== 'newest' ? (
        <View style={styles.activeFiltersRow}>
          {filters.difficulty ? (
            <Badge label={DIFFICULTY_LABELS[filters.difficulty]} tone="accent" />
          ) : null}
          {filters.sort !== 'newest' ? (
            <Badge label={SORT_LABELS[filters.sort]} tone="neutral" />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen
      scroll={false}
      tabBarHeight={tabBarHeight}
      safeBottomInset={safeBottomInset}
      testID="tab-slot-explore"
    >
      {!online && displayedItems.length === 0 ? (
        <View style={styles.loadingWrap}>
          {renderHeaderControls()}
          <ErrorState
            message="İnternet bağlantısı yok. Bağlantı kurulduğunda kurslar yeniden yüklenecek."
            onRetry={() => {
              void browse.coursesQuery.refetch();
            }}
            testID="explore-offline-state"
          />
        </View>
      ) : browse.coursesQuery.isLoading && displayedItems.length === 0 ? (
        <View style={styles.loadingWrap}>
          {renderHeaderControls()}
          <View style={styles.skeletonList} testID="explore-loading-skeleton">
            <Skeleton height={180} />
            <Skeleton height={180} />
          </View>
        </View>
      ) : browse.coursesQuery.error && displayedItems.length === 0 ? (
        <View style={styles.loadingWrap}>
          {renderHeaderControls()}
          <ErrorState
            message={browse.coursesQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
            onRetry={() => {
              void browse.coursesQuery.refetch();
            }}
            testID="explore-error-state"
          />
        </View>
      ) : (
        <FlatList
          key={`explore-${viewMode}-${numColumns}`}
          data={displayedItems}
          numColumns={numColumns}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderHeaderControls}
          columnWrapperStyle={numColumns > 1 ? styles.columnGap : undefined}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: scrollBottomPadding },
          ]}
          renderItem={({ item }) => (
            <View style={numColumns > 1 ? styles.gridItem : undefined}>
              <CourseCard
                courseId={item.id}
                variant={viewMode}
                title={item.title}
                categoryName={item.category?.name}
                categorySlug={item.category?.slug}
                difficultyLabel={DIFFICULTY_LABELS[item.difficulty]}
                coverUrl={item.coverUrl}
                estimatedMinutes={item.estimatedMinutes}
                bookmarked={Boolean(accountId && !activePublicCatalogRepo && bookmarkLookup.has(item.id))}
                onPress={() => router.push(`/course/${activePublicCatalogRepo ? item.slug : item.id}`)}
                onBookmarkPress={accountId && !activePublicCatalogRepo ? () => handleBookmarkPress(item) : undefined}
                testID={`explore-course-${item.id}`}
              />
            </View>
          )}
          ListEmptyComponent={
            <EmptyState
              title={hasActiveFilters ? 'Uygun kurs bulunamadı' : 'Henüz kurs bulunmuyor'}
              description={hasActiveFilters
                ? 'Aramanızı genişletmek için seçili filtreleri temizleyin.'
                : 'Yayımlanmış kurslar burada listelenecek.'}
              icon="compass-outline"
              actionLabel={hasActiveFilters ? 'Filtreleri Temizle' : undefined}
              onAction={hasActiveFilters ? handleClearFilters : undefined}
              testID="explore-empty-state"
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
                testID="explore-load-more"
              />
            ) : undefined
          }
        />
      )}

      <FilterBottomSheet
        visible={filterSheetVisible}
        value={filters}
        categories={categories}
        onApply={handleApplyFilters}
        onClear={handleClearFilters}
        onClose={() => setFilterSheetVisible(false)}
        testID="explore-filter-sheet"
      />

      <BottomSheet
        visible={sortSheetVisible}
        title="Sırala"
        onClose={() => setSortSheetVisible(false)}
        testID="explore-sort-sheet"
      >
        <View style={styles.sortOptions}>
          {(['newest', 'duration', 'title'] as const).map((sortOption) => (
            <Chip
              key={sortOption}
              label={SORT_LABELS[sortOption]}
              selected={filters.sort === sortOption}
              onPress={() => {
                const next = { ...filters, sort: sortOption };
                setFilters(next);
                syncFiltersToUrl(next);
                setSortSheetVisible(false);
              }}
              testID={`explore-sort-${sortOption}`}
            />
          ))}
        </View>
      </BottomSheet>

      <Snackbar
        visible={Boolean(snackbarMessage)}
        message={snackbarMessage ?? ''}
        tone="danger"
        actionLabel={TR_STRINGS.common.close}
        onAction={() => setSnackbarMessage(null)}
        testID="explore-snackbar"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  pathsCard: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  pathsCopy: { flex: 1, gap: 2 },
  controlsBlock: {
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  filterWrap: {
    position: 'relative',
  },
  sortOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  filterCount: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#B51224',
  },
  filterCountText: {
    color: '#FFFFFF',
    fontSize: 9,
    lineHeight: 12,
    fontWeight: '700',
  },
  chipsRow: {
    gap: SPACING.sm,
  },
  activeFiltersRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  loadingWrap: {
    flex: 1,
    gap: SPACING.md,
  },
  skeletonList: {
    gap: SPACING.md,
  },
  listContent: {
    gap: SPACING.md,
  },
  columnGap: {
    gap: SPACING.md,
  },
  gridItem: {
    flex: 1,
  },
});
