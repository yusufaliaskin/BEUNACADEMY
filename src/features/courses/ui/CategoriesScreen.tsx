import React, { useCallback, useMemo } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import type { UserId } from '@/contracts/models';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { useCatalogBrowse } from '@/features/courses/hooks/useCatalogBrowse';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { TR_STRINGS } from '@/localization';
import { useTabBarInset } from '@/design-system/navigation';
import {
  EmptyState,
  ErrorState,
  Header,
  Screen,
  Skeleton,
} from '@/design-system/primitives';
import { CategoryCard } from '@/design-system/learning';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { StaggeredListEntrance } from '@/design-system/motion';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import {
  getDefaultCatalogRepo,
  isGridSpacerCell,
  padGridItems,
} from '@/features/discovery/ui/catalogUiHelpers';

export interface CategoriesScreenProps {
  readonly publicCatalogRepo?: PublicCatalogRepository | null;
  readonly catalogRepo?: SupabaseCatalogRepository;
  readonly accountIdOverride?: UserId | null;
}

/** Public category index backed by the public catalog (local authority first). */
export function CategoriesScreen({
  publicCatalogRepo,
  catalogRepo,
  accountIdOverride,
}: CategoriesScreenProps) {
  const router = useRouter();
  const services = useOptionalAppServices();
  const { session } = useAuthGate();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);
  const { scrollBottomPadding } = useTabBarInset();
  const { isNarrow, isExpandedOrLarger } = useWindowSizeClass();
  const numColumns = isNarrow ? 1 : isExpandedOrLarger ? 3 : 2;

  const publicRepo = publicCatalogRepo ?? services?.publicCatalog ?? null;
  const fallbackRepo = catalogRepo ?? services?.catalog ?? getDefaultCatalogRepo();
  const browse = useCatalogBrowse(publicRepo, fallbackRepo, { limit: 50, sort: 'title' }, true, accountId);

  const categories = useMemo(
    () => browse.categoriesQuery.data ?? [],
    [browse.categoriesQuery.data],
  );
  const gridData = useMemo(
    () => padGridItems(categories, numColumns),
    [categories, numColumns],
  );
  const courseCounts = useMemo(() => {
    const map = new Map<string, number>();
    // A partial catalog cannot establish the total for any category.
    if (!browse.coursesQuery.data || browse.coursesQuery.data.hasMore || browse.coursesQuery.error) return map;
    for (const course of browse.coursesQuery.data?.items ?? []) {
      const slug = course.category?.slug;
      if (slug) map.set(slug, (map.get(slug) ?? 0) + 1);
    }
    return map;
  }, [browse.coursesQuery.data, browse.coursesQuery.error]);

  const error = browse.categoriesQuery.error ?? browse.coursesQuery.error;
  const isLoading = browse.categoriesQuery.isLoading || browse.coursesQuery.isLoading;
  const showCategoriesSkeleton = useDelayedLoading(isLoading);

  const gridKeyExtractor = useCallback(
    (cell: (typeof gridData)[number]) => (isGridSpacerCell(cell) ? cell.key : cell.slug),
    [],
  );

  const renderCategoryItem = useCallback(
    ({ item, index }: { item: (typeof gridData)[number]; index: number }) => {
      if (isGridSpacerCell(item)) {
        return (
          <View
            style={styles.spacer}
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          />
        );
      }
      return (
        <StaggeredListEntrance index={index} style={numColumns > 1 ? styles.item : undefined}>
          <CategoryCard
            title={item.name}
            courseCount={browse.coursesQuery.data && !browse.coursesQuery.data.hasMore && !browse.coursesQuery.error
              ? courseCounts.get(item.slug) ?? 0 : undefined}
            onPress={() => router.push(`/category/${item.slug}`)}
            testID={`categories-item-${item.slug}`}
          />
        </StaggeredListEntrance>
      );
    },
    [numColumns, courseCounts, router, browse.coursesQuery.data, browse.coursesQuery.error],
  );

  return (
    <Screen scroll={false} bottomInset="none" testID="categories-screen">
      <Header title="Kategoriler" subtitle="Tüm öğrenme alanları" showBack onBack={() => safeBack(router, '/(tabs)/explore')} />
      {showCategoriesSkeleton ? (
        <View testID="categories-loading" style={[styles.list, { paddingBottom: scrollBottomPadding }]}>
          <Skeleton height={96} radius={RADIUS.row} />
          <Skeleton height={96} radius={RADIUS.row} />
          <Skeleton height={96} radius={RADIUS.row} />
        </View>
      ) : error && categories.length === 0 ? (
        <ErrorState
          message={error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => {
            void browse.categoriesQuery.refetch();
            void browse.coursesQuery.refetch();
          }}
        />
      ) : (
        <FlatList
          key={`categories-${numColumns}`}
          data={gridData}
          keyExtractor={gridKeyExtractor}
          numColumns={numColumns}
          columnWrapperStyle={numColumns > 1 ? styles.columnGap : undefined}
          contentContainerStyle={[styles.list, { paddingBottom: scrollBottomPadding }]}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          renderItem={renderCategoryItem}
          ListEmptyComponent={
            <EmptyState
              title="Kategori bulunamadı"
              description="Kategoriler yayımlandığında burada listelenecek."
              icon="grid-outline"
            />
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: SPACING.md,
  },
  columnGap: {
    gap: SPACING.md,
  },
  item: {
    flex: 1,
    minWidth: 0,
  },
  spacer: {
    flex: 1,
    minWidth: 0,
  },
});
