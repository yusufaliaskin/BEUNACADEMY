import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { BookmarkItem, CourseListQuery, CourseSummary, UserId } from '@/contracts/models';
import type { PublicCatalogCourseSummary } from '@/features/courses/data/publicCatalogRepository';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { useBookmarks, useSetBookmark } from '@/features/bookmarks/hooks/useBookmarks';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { useCourses } from '@/features/courses/hooks/useCatalog';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { TR_STRINGS } from '@/localization';
import { useTabBarInset } from '@/design-system/navigation';
import {
  Badge,
  EmptyState,
  ErrorState,
  Header,
  OfflineBanner,
  Screen,
  Skeleton,
  Snackbar,
} from '@/design-system/primitives';
import { CourseCard } from '@/design-system/learning';
import { SPACING } from '@/design-system/tokens';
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
  pendingSyncCount?: number;
}

interface SavedDisplayItem {
  readonly bookmark: BookmarkItem;
  readonly course: CourseSummary | null;
}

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
  pendingSyncCount = 0,
}: SavedScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);
  const accountRef = useRef(accountId);
  useLayoutEffect(() => { accountRef.current = accountId; }, [accountId]);
  const { tabBarHeight, safeBottomInset, scrollBottomPadding } = useTabBarInset();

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
  const coursesQuery = useCourses(resolvedCatalogRepo, accountId, { limit: 50 });
  const setBookmarkMutation = useSetBookmark(resolvedBookmarkRepo, accountId);

  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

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

  const showOfflineBanner =
    isOffline ||
    Boolean(session?.isOfflineCached) ||
    isOfflineError(bookmarksQuery.error) ||
    isOfflineError(coursesQuery.error);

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

  return (
    <Screen
      scroll={false}
      tabBarHeight={tabBarHeight}
      safeBottomInset={safeBottomInset}
      testID="tab-slot-saved"
    >
      <View style={styles.headerBlock}>
        <Header title="Kaydedilenler" />
        <OfflineBanner visible={showOfflineBanner} testID="saved-offline-banner" />
        {pendingSyncCount > 0 ? (
          <Badge
            label={TR_STRINGS.common.storedSyncPending}
            tone="warning"
            icon="time-outline"
            testID="saved-pending-badge"
          />
        ) : null}
      </View>

      {bookmarksQuery.isLoading ? (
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
        <FlatList
          data={savedItems}
          keyExtractor={(item) => item.bookmark.id}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: scrollBottomPadding },
          ]}
          renderItem={({ item }) => (
            <CourseCard
              courseId={item.course?.id ?? item.bookmark.itemId}
              variant="list"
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
          )}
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
    marginBottom: SPACING.md,
  },
  skeletonList: {
    gap: SPACING.md,
  },
  listContent: {
    gap: SPACING.md,
  },
});
