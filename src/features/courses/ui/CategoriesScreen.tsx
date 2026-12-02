import React, { useMemo } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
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
import { SPACING } from '@/design-system/tokens';
import { getDefaultCatalogRepo } from '@/features/discovery/ui/catalogUiHelpers';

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
  const { tabBarHeight, safeBottomInset, scrollBottomPadding } = useTabBarInset();
  const { columns } = useWindowSizeClass();

  const publicRepo = publicCatalogRepo ?? services?.publicCatalog ?? null;
  const fallbackRepo = catalogRepo ?? services?.catalog ?? getDefaultCatalogRepo();
  const browse = useCatalogBrowse(publicRepo, fallbackRepo, { limit: 50, sort: 'title' }, true, accountId);

  const categories = browse.categoriesQuery.data ?? [];
  const courses = browse.coursesQuery.data?.items ?? [];

  const courseCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const course of courses) {
      const slug = course.category?.slug;
      if (slug) map.set(slug, (map.get(slug) ?? 0) + 1);
    }
    return map;
  }, [courses]);

  const error = browse.categoriesQuery.error ?? browse.coursesQuery.error;
  const isLoading = browse.categoriesQuery.isLoading || browse.coursesQuery.isLoading;

  return (
    <Screen scroll={false} tabBarHeight={tabBarHeight} safeBottomInset={safeBottomInset} testID="categories-screen">
      <Header title="Kategoriler" subtitle="Tüm öğrenme alanları" showBack onBack={() => router.back()} />
      {isLoading ? (
        <View testID="categories-loading" style={styles.list}>
          <Skeleton height={64} />
          <Skeleton height={64} />
          <Skeleton height={64} />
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
          key={`categories-${columns}`}
          data={categories}
          keyExtractor={(item) => item.slug}
          numColumns={2}
          columnWrapperStyle={styles.columnGap}
          contentContainerStyle={[styles.list, { paddingBottom: scrollBottomPadding }]}
          renderItem={({ item }) => (
            <View style={styles.item}>
              <CategoryCard
                title={item.name}
                courseCount={courseCounts.get(item.slug) ?? 0}
                onPress={() => router.push(`/category/${item.slug}`)}
                testID={`categories-item-${item.slug}`}
              />
            </View>
          )}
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
    gap: SPACING.sm,
  },
  columnGap: {
    gap: SPACING.md,
  },
  item: {
    flex: 1,
  },
});