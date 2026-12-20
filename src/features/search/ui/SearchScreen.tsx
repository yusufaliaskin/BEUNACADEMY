import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { CourseDifficulty, CourseSummary, UserId } from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { useBookmarks, useSetBookmark } from '@/features/bookmarks/hooks/useBookmarks';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogCourseSummary, PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { createLatestRequestGuard } from '@/features/discovery/domain/searchUtils';
import {
  MAX_RECENT_SEARCHES,
  loadRecentSearches,
  readRecentSearches,
  writeRecentSearches,
} from '@/features/search/recentSearchesStorage';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { logSearchTerm } from '@/features/search/data/searchHistoryRepository';
import { TR_STRINGS } from '@/localization';
import { translateText, useLanguage } from '@/localization/languageStore';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useTabBarInset } from '@/design-system/navigation';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import {
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  OfflineBanner,
  Screen,
  SearchField,
  Skeleton,
  Snackbar,
  Text,
} from '@/design-system/primitives';
import { CourseCard } from '@/design-system/learning';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { StaggeredListEntrance } from '@/design-system/motion';
import {
  buildBookmarkLookup,
  createUiOperationId,
  getDefaultBookmarkRepo,
  getDefaultCatalogRepo,
  getDistinctCategoryLabel,
  isOfflineError,
  DIFFICULTY_LABELS,
} from '@/features/discovery/ui/catalogUiHelpers';

export interface SearchScreenProps {
  catalogRepo?: SupabaseCatalogRepository;
  publicCatalogRepo?: PublicCatalogRepository;
  bookmarkRepo?: SupabaseBookmarkRepository;
  accountIdOverride?: UserId | null;
  debounceMs?: number;
  autoFocus?: boolean;
  isOffline?: boolean;
}

export function SearchScreen({
  catalogRepo,
  publicCatalogRepo,
  bookmarkRepo,
  accountIdOverride,
  debounceMs = 250,
  autoFocus = false,
  isOffline = false,
}: SearchScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const language = useLanguage();
  const clearLabel = translateText(TR_STRINGS.common.clear, language);
  const { gutter } = useWindowSizeClass();
  const { session } = useAuthGate();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);
  const accountScopeKey = accountId ?? 'anonymous';
  const { scrollBottomPadding } = useTabBarInset();
  const online = useOnlineStatus();

  const appServices = useOptionalAppServices();
  const activePublicCatalogRepo = publicCatalogRepo ?? appServices?.publicCatalog ?? null;
  const resolvedCatalogRepo = useMemo(
    () => catalogRepo ?? appServices?.catalog ?? getDefaultCatalogRepo(),
    [catalogRepo, appServices],
  );
  const resolvedBookmarkRepo = useMemo(
    () => bookmarkRepo ?? appServices?.bookmarks ?? getDefaultBookmarkRepo(),
    [bookmarkRepo, appServices],
  );

  const [queryText, setQueryText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [results, setResults] = useState<readonly (CourseSummary | PublicCatalogCourseSummary)[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<AppError | null>(null);
  const [recentByAccount, setRecentByAccount] = useState<Readonly<Record<string, readonly string[]>>>(
    () => {
      const stored = readRecentSearches(accountScopeKey);
      return stored.length > 0 ? { [accountScopeKey]: stored } : {};
    },
  );
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | CourseDifficulty>('all');

  const categoriesQuery = useQuery({
    queryKey: ['catalog-browse', 'search', 'categories'],
    queryFn: async () => {
      const result = await (activePublicCatalogRepo ?? resolvedCatalogRepo).listCategories();
      if (!result.ok) throw result.error;
      return result.data.map((category) => ({ slug: category.slug, name: category.name }));
    },
  });

  const guardRef = useRef(createLatestRequestGuard());
  const bookmarksQuery = useBookmarks(resolvedBookmarkRepo, accountId);
  const setBookmarkMutation = useSetBookmark(resolvedBookmarkRepo, accountId);

  const bookmarkLookup = useMemo(
    () => buildBookmarkLookup(bookmarksQuery.data),
    [bookmarksQuery.data],
  );

  const recentSearches = recentByAccount[accountScopeKey] ?? [];

  const executeSearch = useCallback(
    async (term: string, category: string, difficulty: 'all' | CourseDifficulty) => {
      if (!term) return;
      const handle = guardRef.current.next();
      setDebouncedQuery(term);
      setIsSearching(true);
      setSearchError(null);

      try {
        const res = await (activePublicCatalogRepo ?? resolvedCatalogRepo).listCourses({
          query: term,
          limit: 25,
          ...(category !== 'all' ? { category } : {}),
          ...(difficulty !== 'all' ? { difficulty } : {}),
        });
        if (!guardRef.current.isLatest(handle.id) || handle.signal.aborted) {
          return;
        }
        if (res.ok) {
          setResults(res.data.items);
          setRecentByAccount((prev) => {
            const current = prev[accountScopeKey] ?? [];
            const next = [term, ...current.filter((item) => item !== term)].slice(
              0,
              MAX_RECENT_SEARCHES,
            );
            writeRecentSearches(accountScopeKey, next);
            if (accountId) void logSearchTerm(accountId, term);
            return { ...prev, [accountScopeKey]: next };
          });
        } else {
          setSearchError(res.error);
          setResults([]);
        }
      } finally {
        if (guardRef.current.isLatest(handle.id)) {
          setIsSearching(false);
        }
      }
    },
    [resolvedCatalogRepo, activePublicCatalogRepo, accountScopeKey, accountId],
  );

  const handleChangeQuery = (text: string) => {
    setQueryText(text);
    if (!text.trim()) {
      guardRef.current.cancelAll();
      setDebouncedQuery('');
      setResults([]);
      setSearchError(null);
      setIsSearching(false);
    }
  };

  useEffect(() => {
    const trimmed = queryText.trim();
    if (!trimmed) return;

    const timer = setTimeout(() => {
      void executeSearch(trimmed, categoryFilter, difficultyFilter);
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [queryText, debounceMs, executeSearch, categoryFilter, difficultyFilter]);

  useEffect(() => {
    const guard = guardRef.current;
    return () => {
      guard.cancelAll();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await loadRecentSearches(accountScopeKey);
      if (cancelled || stored.length === 0) return;
      setRecentByAccount((prev) =>
        prev[accountScopeKey]?.length ? prev : { ...prev, [accountScopeKey]: stored },
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [accountScopeKey]);

  const showOfflineBanner = !online
    ? results.length > 0
    : isOffline || Boolean(session?.isOfflineCached) || isOfflineError(searchError);

  const handleBookmarkPress = useCallback((course: CourseSummary | PublicCatalogCourseSummary) => {
    const existing = bookmarkLookup.get(course.id);
    setBookmarkMutation.mutate(
      {
        itemType: 'course',
        itemId: course.id,
        desiredState: !existing,
        expectedRevision: existing?.revision ?? 0,
        operationId: createUiOperationId('search-bookmark'),
      },
      {
        onError: (err) => {
          setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
        },
      },
    );
  }, [bookmarkLookup, setBookmarkMutation]);

  const handleClearSearch = () => {
    setQueryText('');
    setDebouncedQuery('');
    setResults([]);
    setSearchError(null);
  };

  const hasActiveFilters = categoryFilter !== 'all' || difficultyFilter !== 'all';

  const handleResetFilters = () => {
    setCategoryFilter('all');
    setDifficultyFilter('all');
  };

  const resultKeyExtractor = useCallback((item: CourseSummary | PublicCatalogCourseSummary) => item.id, []);

  const renderSearchResult = useCallback(
    ({ item, index }: { item: CourseSummary | PublicCatalogCourseSummary; index: number }) => (
      <StaggeredListEntrance index={index}>
        <CourseCard
          courseId={item.id}
          variant="list"
          title={item.title}
          categoryName={getDistinctCategoryLabel(item.category?.name, item.title)}
          categorySlug={item.category?.slug ?? item.category?.name}
          difficultyLabel={DIFFICULTY_LABELS[item.difficulty]}
          coverUrl={item.coverUrl}
          lessonCount={'lessonCount' in item ? item.lessonCount : null}
          estimatedMinutes={item.estimatedMinutes}
          bookmarked={bookmarkLookup.has(item.id)}
          onPress={() => router.push(`/course/${activePublicCatalogRepo ? item.slug : item.id}`)}
          onBookmarkPress={accountId && !activePublicCatalogRepo ? () => handleBookmarkPress(item) : undefined}
          style={styles.resultCard}
          testID={`search-result-${item.id}`}
        />
      </StaggeredListEntrance>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accountId, activePublicCatalogRepo, bookmarkLookup, router],
  );

  return (
    <Screen
      scroll={false}
      bottomInset="none"
      testID="tab-slot-search"
    >
      <View style={styles.topBlock}>
        <Header title="Arama" />

        <OfflineBanner visible={showOfflineBanner} testID="search-offline-banner" />

        <SearchField
          value={queryText}
          onChangeText={handleChangeQuery}
          onClear={handleClearSearch}
          autoFocus={autoFocus}
          placeholder="Kurs veya konu ara..."
          testID="search-input"
        />

        <View style={styles.filters}>
          <View style={styles.filterHeaderRow}>
            <Text variant="label" tone="secondary">Kategori filtresi</Text>
            {hasActiveFilters ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${clearLabel}, ${translateText('Kategori filtresi', language)}`}
                onPress={handleResetFilters}
                style={({ pressed }) => [styles.inlineAction, pressed ? styles.inlineActionPressed : null]}
                testID="search-reset-filters"
              >
                <Text variant="caption" tone="accent">{TR_STRINGS.common.clear}</Text>
              </Pressable>
            ) : null}
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.horizontalChips, { paddingRight: gutter }]}
          >
            <Chip
              label="Tümü"
              selected={categoryFilter === 'all'}
              onPress={() => setCategoryFilter('all')}
              testID="search-filter-category-all"
            />
            {(categoriesQuery.data ?? []).map((category) => (
              <Chip
                key={category.slug}
                label={category.name}
                selected={categoryFilter === category.slug}
                onPress={() => setCategoryFilter(category.slug)}
                testID={`search-filter-category-${category.slug}`}
              />
            ))}
          </ScrollView>
          {categoriesQuery.isError ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kategoriler yüklenemedi. Yeniden dene"
              onPress={() => void categoriesQuery.refetch()}
              style={({ pressed }) => [styles.inlineAction, pressed ? styles.inlineActionPressed : null]}
              testID="search-retry-categories"
            >
              <Text variant="label" tone="accent">Kategoriler yüklenemedi · Yeniden dene</Text>
            </Pressable>
          ) : null}

          <Text variant="label" tone="secondary">Seviye</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.horizontalChips, { paddingRight: gutter }]}
          >
            <Chip
              label="Tümü"
              selected={difficultyFilter === 'all'}
              onPress={() => setDifficultyFilter('all')}
              testID="search-filter-level-all"
            />
            {(['beginner', 'intermediate', 'advanced'] as const).map((level) => (
              <Chip
                key={level}
                label={DIFFICULTY_LABELS[level]}
                selected={difficultyFilter === level}
                onPress={() => setDifficultyFilter(level)}
                testID={`search-filter-level-${level}`}
              />
            ))}
          </ScrollView>
        </View>
      </View>

      {!debouncedQuery ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.idleBlock, { paddingBottom: scrollBottomPadding }]}
        >
          {recentSearches.length > 0 ? (
            <View style={styles.recentSection} testID="search-recent-section">
              <View style={styles.recentHeader}>
                <Text variant="label" tone="secondary">
                  Son Aramalar
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${clearLabel}, ${translateText('Son Aramalar', language)}`}
                  onPress={() => {
                    writeRecentSearches(accountScopeKey, []);
                    setRecentByAccount((prev) => ({ ...prev, [accountScopeKey]: [] }));
                  }}
                  style={({ pressed }) => [styles.inlineAction, pressed ? styles.inlineActionPressed : null]}
                  testID="search-clear-recent"
                >
                  <Text variant="label" tone="accent">{TR_STRINGS.common.clear}</Text>
                </Pressable>
              </View>
              <View style={styles.recentChips}>
                {recentSearches.map((term) => (
                  <Chip
                    key={term}
                    label={term}
                    leadingIcon="time-outline"
                    onPress={() => {
                      setQueryText(term);
                      setDebouncedQuery(term);
                    }}
                  />
                ))}
              </View>
            </View>
          ) : null}

          <View
            style={[
              styles.idleHintCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border.subtle,
              },
            ]}
            testID="search-empty-state"
          >
            <View style={[styles.idleIconBadge, { backgroundColor: colors.brand.soft }]}>
              <Icon name="search-outline" size={24} color={colors.brand.primary} />
            </View>
            <Text variant="cardTitle" align="center">
              Öğrenmek istediğiniz konuyu arayın
            </Text>
            <Text variant="bodySmall" tone="secondary" align="center" style={styles.idleHintText}>
              Kurs adı, kategori veya konu başlığı yazarak arayın.
            </Text>
            <Button
              label={TR_STRINGS.learning.exploreCourses}
              variant="secondary"
              size="sm"
              onPress={() => router.push('/(tabs)/explore')}
              testID="search-explore-cta"
            />
          </View>
        </ScrollView>
      ) : isSearching ? (
        <View style={[styles.skeletonList, { paddingBottom: scrollBottomPadding }]} testID="search-loading-skeleton">
          <Skeleton height={100} radius={RADIUS.row} />
          <Skeleton height={100} radius={RADIUS.row} />
          <Skeleton height={100} radius={RADIUS.row} />
        </View>
      ) : searchError ? (
        <ErrorState
          message={searchError.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => {
            void executeSearch(debouncedQuery, categoryFilter, difficultyFilter);
          }}
          testID="search-error-state"
        />
      ) : results.length === 0 ? (
        <EmptyState
          title="Sonuç bulunamadı"
          description={`"${debouncedQuery}" için eşleşen kurs bulunamadı.`}
          icon="search-outline"
          actionLabel="Aramayı Temizle"
          onAction={handleClearSearch}
          testID="search-no-results-state"
        />
      ) : (
        <FlatList
          data={results}
          keyExtractor={resultKeyExtractor}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          ListHeaderComponent={
            <Text variant="metadata" tone="secondary" tabular style={styles.resultsCount}>
              {results.length} sonuç
            </Text>
          }
          contentContainerStyle={[
            styles.resultsList,
            { paddingBottom: scrollBottomPadding },
          ]}
          renderItem={renderSearchResult}
        />
      )}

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

const styles = StyleSheet.create({
  topBlock: {
    gap: SPACING.md,
    marginBottom: SPACING.sm,
  },
  filters: {
    gap: SPACING.sm,
  },
  filterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  horizontalChips: {
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
    paddingLeft: SPACING.xs,
  },
  inlineAction: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  inlineActionPressed: {
    opacity: 0.72,
  },
  idleBlock: {
    gap: SPACING.lg,
    paddingTop: SPACING.xs,
  },
  idleHintCard: {
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.xl,
    borderRadius: RADIUS.card,
    borderWidth: BORDER_WIDTH.thin,
  },
  idleIconBadge: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  idleHintText: {
    maxWidth: 320,
    marginBottom: SPACING.xs,
  },
  recentSection: {
    gap: SPACING.sm,
  },
  recentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  recentChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  skeletonList: {
    gap: SPACING.md,
  },
  resultsCount: {
    marginBottom: SPACING.xs,
  },
  resultsList: {
    gap: SPACING.md,
  },
  resultCard: {
    minHeight: 100,
  },
});
