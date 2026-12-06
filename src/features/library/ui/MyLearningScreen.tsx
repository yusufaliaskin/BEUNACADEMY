import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { CourseProgress, CourseSummary, UserId } from '@/contracts/models';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { useLearnerCourses } from '@/features/courses/hooks/useCatalog';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { TR_STRINGS } from '@/localization';
import { useTabBarInset } from '@/design-system/navigation';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Header,
  OfflineBanner,
  Screen,
  Segment,
} from '@/design-system/primitives';
import { MyLearningSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import { CourseCard } from '@/design-system/learning';
import { SPACING } from '@/design-system/tokens';
import {
  getDefaultCatalogRepo,
  isOfflineError,
} from '@/features/discovery/ui/catalogUiHelpers';

export interface MyLearningEntry {
  readonly course: CourseSummary;
  readonly progress: CourseProgress;
  readonly lastLessonTitle?: string | null;
}

export interface MyLearningScreenProps {
  catalogRepo?: SupabaseCatalogRepository;
  accountIdOverride?: UserId | null;
  learningEntries?: readonly MyLearningEntry[];
  isOffline?: boolean;
  pendingSyncCount?: number;
}

type LearningFilterTab = 'in_progress' | 'completed';

export function MyLearningScreen({
  catalogRepo,
  accountIdOverride,
  learningEntries,
  isOffline = false,
  pendingSyncCount = 0,
}: MyLearningScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);
  const { tabBarHeight, safeBottomInset, scrollBottomPadding } = useTabBarInset();

  const appServices = useOptionalAppServices();
  const resolvedCatalogRepo = useMemo(
    () => catalogRepo ?? appServices?.catalog ?? getDefaultCatalogRepo(),
    [catalogRepo, appServices],
  );
  const [segment, setSegment] = useState<LearningFilterTab>('in_progress');
  const online = useOnlineStatus();
  const coursesQuery = useLearnerCourses(resolvedCatalogRepo, accountId, segment === 'completed', learningEntries === undefined);

  const scopedEntries = useMemo(() => {
    if (!accountId) return [];
    const entries = (learningEntries ?? coursesQuery.data?.pages.flatMap((page) => page.items) ?? []).filter((entry) => entry.progress.profileId === accountId);
    return [...new Map(entries.map((entry) => [entry.course.id, entry])).values()];
  }, [learningEntries, coursesQuery.data, accountId]);

  const filteredEntries = useMemo(() => {
    return scopedEntries.filter((entry) => {
      const isCompleted = Boolean(entry.progress.completedAt);
      return segment === 'completed' ? isCompleted : !isCompleted;
    });
  }, [scopedEntries, segment]);

  const showOfflineBanner = !online
    ? scopedEntries.length > 0
    : isOffline || Boolean(session?.isOfflineCached) || isOfflineError(coursesQuery.error);

  const handleOpenEntry = (entry: MyLearningEntry) => {
    if (entry.progress.lastLessonId) {
      router.push({ pathname: '/lesson/[id]', params: { id: entry.progress.lastLessonId, courseId: entry.course.id } });
    } else {
      router.push(`/course/${entry.course.id}`);
    }
  };

  return (
    <Screen
      scroll={false}
      tabBarHeight={tabBarHeight}
      safeBottomInset={safeBottomInset}
      testID="tab-slot-my-learning"
    >
      <View style={styles.headerBlock}>
        <Header title="Öğrenimim" />

        <OfflineBanner visible={showOfflineBanner} testID="my-learning-offline-banner" />

        {pendingSyncCount > 0 ? (
          <Badge
            label={TR_STRINGS.common.storedSyncPending}
            tone="warning"
            icon="time-outline"
            testID="my-learning-pending-badge"
          />
        ) : null}

        <Segment
          options={[
            { value: 'in_progress', label: 'Devam Eden' },
            { value: 'completed', label: 'Tamamlanan' },
          ]}
          value={segment}
          onChange={setSegment}
          testID="my-learning-segment"
        />
      </View>

      {!accountId ? (
        <ErrorState message="Öğrenimlerinizi görmek için oturum açın." />
      ) : !online && scopedEntries.length === 0 && coursesQuery.data === undefined ? (
        <ErrorState
          message="İnternet bağlantısı yok. Bağlantı kurulduğunda öğrenimleriniz yeniden yüklenecek."
          onRetry={() => {
            void coursesQuery.refetch();
          }}
          testID="my-learning-offline-state"
        />
      ) : learningEntries === undefined && coursesQuery.isLoading && scopedEntries.length === 0 && coursesQuery.data === undefined ? (
        <MyLearningSkeleton />
      ) : learningEntries === undefined && coursesQuery.error && scopedEntries.length === 0 && coursesQuery.data === undefined ? (
        <ErrorState
          message={coursesQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => {
            void coursesQuery.refetch();
          }}
          testID="my-learning-error-state"
        />
      ) : (
        <FlatList
          data={filteredEntries}
          keyExtractor={(item) => item.course.id}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: scrollBottomPadding },
          ]}
          renderItem={({ item }) => (
            <CourseCard
              courseId={item.course.id}
              variant="list"
              title={item.course.title}
              categoryName={item.lastLessonTitle ?? item.course.category?.name}
              coverUrl={item.course.coverUrl}
              lessonCount={item.course.lessonCount}
              estimatedMinutes={item.course.estimatedMinutes}
              progressPercent={item.progress.percent}
              onPress={() => handleOpenEntry(item)}
              testID={`my-learning-course-${item.course.id}`}
            />
          )}
          ListEmptyComponent={
            <EmptyState
              title={
                segment === 'completed'
                  ? 'Henüz tamamlanan kursunuz yok'
                  : 'Henüz devam eden kursunuz yok'
              }
              description={
                segment === 'completed'
                  ? 'Tamamladığınız kurslar burada listelenir.'
                  : 'Keşfet sekmesinden bir kursa kaydolarak öğrenmeye başlayabilirsiniz.'
              }
              icon="book-outline"
              actionLabel={TR_STRINGS.learning.exploreCourses}
              onAction={() => router.push('/(tabs)/explore')}
              testID="my-learning-empty-state"
            />
          }
          ListFooterComponent={coursesQuery.hasNextPage ? <Button label="Daha fazla göster" onPress={() => void coursesQuery.fetchNextPage()} loading={coursesQuery.isFetchingNextPage} /> : undefined}
        />
      )}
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
