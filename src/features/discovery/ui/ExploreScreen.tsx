import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMeasuredGridColumns, useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import type { UserId } from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { useBookmarks, useSetBookmark } from '@/features/bookmarks/hooks/useBookmarks';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogCourseSummary, PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { useCatalogBrowse } from '@/features/courses/hooks/useCatalogBrowse';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { useTabBarInset } from '@/design-system/navigation';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  IconButton,
  OfflineBanner,
  Screen,
  Snackbar,
  Text,
  BottomSheet,
  Radio,
} from '@/design-system/primitives';
import { ExploreSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import { CourseCard } from '@/design-system/learning';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { useContentRevealMotion, StaggeredListEntrance } from '@/design-system/motion';
import {
  buildBookmarkLookup,
  createUiOperationId,
  DIFFICULTY_LABELS,
  getDefaultBookmarkRepo,
  getDefaultCatalogRepo,
  getDistinctCategoryLabel,
  isGridSpacerCell,
  isOfflineError,
  padGridItems,
  SORT_LABELS,
} from './catalogUiHelpers';
import { FilterBottomSheet, type CatalogFilterState } from './FilterBottomSheet';

export interface ExploreScreenProps {
  catalogRepo?: SupabaseCatalogRepository;
  publicCatalogRepo?: PublicCatalogRepository;
  bookmarkRepo?: SupabaseBookmarkRepository;
  accountIdOverride?: UserId | null;
  isOffline?: boolean;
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
}: ExploreScreenProps) {
  const router = useRouter();
  const routeParams = useLocalSearchParams<{ category?: string | string[]; difficulty?: string | string[]; sort?: string | string[] }>();
  const pickParam = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const routeCategory = pickParam(routeParams.category);
  const routeDifficultyRaw = pickParam(routeParams.difficulty);
  const routeSortRaw = pickParam(routeParams.sort);
  const routeDifficulty = routeDifficultyRaw === 'beginner' || routeDifficultyRaw === 'intermediate' || routeDifficultyRaw === 'advanced' ? routeDifficultyRaw : undefined;
  const routeSort = routeSortRaw === 'newest' || routeSortRaw === 'duration' || routeSortRaw === 'title' || routeSortRaw === 'liked' ? routeSortRaw : undefined;
  const { columns, fontScale, gutter, isNarrow, isMediumOrLarger } = useWindowSizeClass();
  const { columns: fittingColumns, onLayout: onContentLayout } = useMeasuredGridColumns(columns, fontScale);
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const online = useOnlineStatus();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);
  const { scrollBottomPadding } = useTabBarInset();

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

  const syncFiltersToUrl = useCallback((next: CatalogFilterState) => {
    lastRouteStateKeyRef.current = `${next.category ?? ''}|${next.difficulty ?? ''}|${next.sort}`;
    router.setParams({
      category: next.category,
      difficulty: next.difficulty,
      sort: next.sort === DEFAULT_FILTERS.sort ? undefined : next.sort,
    } as never);
  }, [router]);
  const selectedCategoryId = filters.category;
  const [extraItemsPage, setExtraItemsPage] = useState<{
    readonly scope: string;
    readonly items: readonly PublicCatalogCourseSummary[];
  } | null>(null);
  const [extraCursorPage, setExtraCursorPage] = useState<{
    readonly scope: string;
    readonly cursor: string | null;
  } | null>(null);
  const [viewModeOverride, setViewModeOverride] = useState<'grid' | 'list' | null>(null);
  const viewMode: 'grid' | 'list' = viewModeOverride ?? (isMediumOrLarger ? 'grid' : 'list');
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const filterOpenerRef = useRef<React.ComponentRef<typeof Pressable> | null>(null);
  const openFilterSheet = useCallback(() => {
    setFilterSheetVisible(true);
  }, []);
  const restoreFilterFocus = useCallback(() => {
    const opener = filterOpenerRef.current;
    if (typeof document === 'undefined' || !opener) return false;
    const webOpener = opener as unknown as HTMLElement;
    if (!webOpener.isConnected) return false;
    webOpener.focus();
    return true;
  }, []);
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

  const categories = useMemo(() => browse.categoriesQuery.data ?? [], [browse.categoriesQuery.data]);
  const showExploreSkeleton = useDelayedLoading(browse.coursesQuery.isLoading);
  const numColumns = viewMode === 'grid' ? fittingColumns : 1;
  const gridData = useMemo(
    () => padGridItems(displayedItems, numColumns),
    [displayedItems, numColumns],
  );
  const activeFilterCount = [selectedCategoryId, filters.difficulty, filters.sort !== 'newest' ? filters.sort : null].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0;

  const showOfflineBanner = !online
    ? displayedItems.length > 0
    : isOffline ||
      Boolean(session?.isOfflineCached) ||
      isOfflineError(browse.coursesQuery.error) ||
      isOfflineError(browse.categoriesQuery.error);

  const handleSelectCategory = useCallback((categoryId: string | undefined) => {
    paginationRequestId.current += 1;
    const next = { ...filters, category: categoryId };
    setFilters(next);
    syncFiltersToUrl(next);
  }, [filters, syncFiltersToUrl]);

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

  const handleBookmarkPress = useCallback((course: Pick<PublicCatalogCourseSummary, 'id'>) => {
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
  }, [bookmarkLookup, setBookmarkMutation]);

  const renderHeaderControls = useCallback(() => (
    <View style={styles.controlsBlock}>
      <Header
        title="Keşfet"
        rightSlot={
          <>
            <IconButton
              name="swap-vertical-outline"
              variant="surface"
              accessibilityLabel="Sırala"
              selected={filters.sort !== DEFAULT_FILTERS.sort}
              onPress={() => setSortSheetVisible(true)}
              testID="explore-sort-button"
            />
            <View style={styles.filterWrap}>
              <IconButton
                ref={filterOpenerRef}
                name="options-outline"
                variant="surface"
                accessibilityLabel={hasActiveFilters ? `Filtrele, ${activeFilterCount} etkin filtre` : 'Filtrele'}
                selected={hasActiveFilters}
                onPress={openFilterSheet}
                testID="explore-filter-button"
              />
              {hasActiveFilters ? (
                <View
                  pointerEvents="none"
                  accessible={false}
                  style={[
                    styles.filterCount,
                    {
                      backgroundColor: colors.primaryAction.background,
                      borderColor: colors.canvas,
                    },
                  ]}
                  testID="explore-filter-count"
                >
                  <Text
                    variant="metadata"
                    tabular
                    style={[styles.filterCountText, { color: colors.primaryAction.foreground }]}
                  >
                    {activeFilterCount}
                  </Text>
                </View>
              ) : null}
            </View>
          </>
        }
      />

      <OfflineBanner visible={showOfflineBanner} testID="explore-offline-banner" />

      {appServices?.learningPaths ? (
        <Card
          style={[styles.pathsCard, isNarrow ? styles.pathsCardStacked : null]}
          testID="explore-learning-paths-entry"
        >
          <View style={styles.pathsLeading}>
            <View style={[styles.pathsIconBadge, { backgroundColor: colors.brand.soft }]}>
              <Icon name="map-outline" size={20} color={colors.brand.primary} />
            </View>
            <View style={styles.pathsCopy}>
              <Text variant="cardTitle">
                Öğrenme Yolları
              </Text>
              <Text variant="bodySmall" tone="secondary">
                Kursları önerilen sırayla takip edin.
              </Text>
            </View>
          </View>
          <Button
            label="Yolları Gör"
            variant="secondary"
            size="sm"
            trailingIcon="arrow-forward"
            fullWidth={isNarrow}
            onPress={() => router.push('/learning-paths' as never)}
            testID="explore-learning-paths-button"
          />
        </Card>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.chipsRow, { paddingRight: gutter }]}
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

      <View style={styles.subToolbar}>
        <View style={styles.subToolbarMeta}>
          <Text variant="metadata" tone="secondary" tabular>
            {displayedItems.length > 0 ? `${displayedItems.length} kurs` : SORT_LABELS[filters.sort]}
          </Text>
          {filters.difficulty ? (
            <Badge label={DIFFICULTY_LABELS[filters.difficulty]} tone="accent" />
          ) : null}
          {filters.sort !== 'newest' ? (
            <Badge label={SORT_LABELS[filters.sort]} tone="neutral" />
          ) : null}
        </View>
        <IconButton
          name={viewMode === 'grid' ? 'list-outline' : 'grid-outline'}
          variant="surface"
          accessibilityLabel={viewMode === 'grid' ? 'Liste görünümü' : 'Izgara görünümü'}
          onPress={() => setViewModeOverride(viewMode === 'grid' ? 'list' : 'grid')}
          testID="explore-view-toggle"
        />
      </View>
    </View>
  ), [
    filters.sort, filters.difficulty, hasActiveFilters, activeFilterCount,
    openFilterSheet, colors, showOfflineBanner, appServices, isNarrow,
    router, selectedCategoryId, categories, handleSelectCategory,
    browse.categoriesQuery,
    displayedItems.length, viewMode, gutter, setSortSheetVisible, setViewModeOverride,
  ]);

  const gridKeyExtractor = useCallback(
    (cell: (typeof gridData)[number]) => (isGridSpacerCell(cell) ? cell.key : cell.id),
    [],
  );

  const renderGridItem = useCallback(
    ({ item, index }: { item: (typeof gridData)[number]; index: number }) => {
      if (isGridSpacerCell(item)) {
        return (
          <View
            style={styles.gridSpacer}
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          />
        );
      }
      return (
        <StaggeredListEntrance index={index} style={numColumns > 1 ? styles.gridItem : undefined}>
          <CourseCard
            courseId={item.id}
            variant={viewMode}
            title={item.title}
            categoryName={getDistinctCategoryLabel(item.category?.name, item.title)}
            categorySlug={item.category?.slug ?? item.category?.name}
            difficultyLabel={DIFFICULTY_LABELS[item.difficulty]}
            coverUrl={item.coverUrl}
            estimatedMinutes={item.estimatedMinutes}
            bookmarked={Boolean(accountId && !activePublicCatalogRepo && bookmarkLookup.has(item.id))}
            onPress={() => router.push(`/course/${activePublicCatalogRepo ? item.slug : item.id}`)}
            onBookmarkPress={accountId && !activePublicCatalogRepo ? () => handleBookmarkPress(item) : undefined}
            style={viewMode === 'list' ? styles.listCard : styles.gridCard}
            testID={`explore-course-${item.id}`}
          />
        </StaggeredListEntrance>
      );
    },
    [numColumns, viewMode, accountId, activePublicCatalogRepo, bookmarkLookup, router, handleBookmarkPress],
  );

  const contentReveal = useContentRevealMotion({ active: !browse.coursesQuery.isLoading });

  return (
    <Screen
      scroll={false}
      bottomInset="none"
      testID="tab-slot-explore"
    >
      <Animated.View onLayout={onContentLayout} style={[contentReveal.animatedStyle, styles.exploreContentWrap]}>
      {!online && displayedItems.length === 0 ? (
        <View style={[styles.loadingWrap, { paddingBottom: scrollBottomPadding }]}>
          {renderHeaderControls()}
          <ErrorState
            message="İnternet bağlantısı yok. Bağlantı kurulduğunda kurslar yeniden yüklenecek."
            onRetry={() => {
              void browse.coursesQuery.refetch();
            }}
            testID="explore-offline-state"
          />
        </View>
      ) : showExploreSkeleton && displayedItems.length === 0 ? (
        <View style={[styles.loadingWrap, { paddingBottom: scrollBottomPadding }]}>
          {renderHeaderControls()}
          <ExploreSkeleton />
        </View>
      ) : browse.coursesQuery.error && displayedItems.length === 0 ? (
        <View style={[styles.loadingWrap, { paddingBottom: scrollBottomPadding }]}>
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
          data={gridData}
          numColumns={numColumns}
          keyExtractor={gridKeyExtractor}
          ListHeaderComponent={renderHeaderControls}
          columnWrapperStyle={numColumns > 1 ? styles.columnGap : undefined}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: scrollBottomPadding },
          ]}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          renderItem={renderGridItem}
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
        onReturnFocus={restoreFilterFocus}
      />

      <BottomSheet
        visible={sortSheetVisible}
        title="Sırala"
        onClose={() => setSortSheetVisible(false)}
        testID="explore-sort-sheet"
      >
        <View style={styles.sortOptions}>
          {(['newest', 'duration', 'title', 'liked'] as const).map((sortOption) => {
            const isSelected = filters.sort === sortOption;
            return (
              <Radio
                key={sortOption}
                label={SORT_LABELS[sortOption]}
                selected={isSelected}
                onSelect={() => {
                  const next = { ...filters, sort: sortOption };
                  setFilters(next);
                  syncFiltersToUrl(next);
                  setSortSheetVisible(false);
                }}
                testID={`explore-sort-${sortOption}`}
              />
            );
          })}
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
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  exploreContentWrap: {
    flex: 1,
  },
  pathsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    borderRadius: RADIUS.row,
    padding: SPACING.md,
  },
  pathsCardStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  pathsLeading: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  pathsIconBadge: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pathsCopy: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
  controlsBlock: {
    gap: SPACING.md,
    marginBottom: SPACING.sm,
  },
  filterWrap: {
    position: 'relative',
  },
  subToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    minHeight: 44,
  },
  subToolbarMeta: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  sortOptions: {
    gap: SPACING.sm,
  },
  filterCount: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.thin,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterCountText: {
    fontWeight: '700',
  },
  chipsRow: {
    gap: SPACING.sm,
  },
  loadingWrap: {
    flex: 1,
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
    minWidth: 0,
  },
  gridSpacer: {
    flex: 1,
    minWidth: 0,
  },
  listCard: {
    minHeight: 100,
  },
  gridCard: {
    minHeight: 260,
  },
});
