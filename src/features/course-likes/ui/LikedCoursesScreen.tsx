import React, { useCallback, useMemo } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { StaggeredListEntrance } from '@/design-system/motion';
import { EmptyState, ErrorState, Header, Screen, Skeleton } from '@/design-system/primitives';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { CourseCard } from '@/design-system/learning';
import {
  getDistinctCategoryLabel,
  isGridSpacerCell,
  padGridItems,
} from '@/features/discovery/ui/catalogUiHelpers';
import { SupabaseCourseLikeRepository } from '../data/supabaseCourseLikeRepository';
import { useLikedCourses } from '../providers/CourseLikeProvider';

export function LikedCoursesScreen() {
  const router = useRouter();
  const { session } = useAuthGate();
  const { columns, isMediumOrLarger } = useWindowSizeClass();
  const accountId = session?.user.id ?? null;
  const repo = useMemo(() => new SupabaseCourseLikeRepository(), []);
  const query = useLikedCourses(repo, accountId);

  const items = useMemo(() => query.data ?? [], [query.data]);
  const showSkeleton = useDelayedLoading(query.isLoading);
  const numColumns = isMediumOrLarger ? columns : 1;
  const variant = numColumns > 1 ? 'grid' : 'list';
  const gridData = useMemo(() => padGridItems(items, numColumns), [items, numColumns]);

  const gridKeyExtractor = useCallback(
    (cell: (typeof gridData)[number]) => (isGridSpacerCell(cell) ? cell.key : cell.id),
    [],
  );

  const renderLikedItem = useCallback(
    ({ item: course, index }: { item: (typeof gridData)[number]; index: number }) => {
      if (isGridSpacerCell(course)) {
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
            courseId={course.id}
            variant={variant}
            title={course.title}
            categoryName={getDistinctCategoryLabel(course.categoryName, course.title)}
            categorySlug={course.categoryName}
            difficultyLabel={undefined}
            coverUrl={course.coverUrl}
            estimatedMinutes={course.estimatedMinutes}
            onPress={() => router.push(`/course/${course.slug}`)}
            style={variant === 'list' ? styles.listCard : styles.gridCard}
            testID={`liked-course-${course.id}`}
          />
        </StaggeredListEntrance>
      );
    },
    [numColumns, variant, router],
  );

  return (
    <Screen scroll={false} maxWidth="reading" testID="liked-courses-screen">
      <Header title="Beğenilen Kurslar" showBack onBack={() => safeBack(router, '/profile')} />
      {!accountId ? (
        <ErrorState
          message="Beğenilen kursları görmek için oturum açın."
          actionLabel="Giriş Yap"
          onAction={() => router.push('/(auth)/login')}
          testID="liked-courses-signin"
        />
      ) : showSkeleton ? (
        <View style={styles.list}>
          <Skeleton height={100} radius={RADIUS.row} />
          <Skeleton height={100} radius={RADIUS.row} />
          <Skeleton height={100} radius={RADIUS.row} />
        </View>
      ) : query.isError ? (
        <ErrorState message={query.error.safeMessage} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="Beğenilen kurs yok"
          description="Kurs kartlarındaki kalp simgesiyle beğendiğiniz kurslar burada listelenir."
          icon="heart-outline"
          actionLabel="Kursları Keşfet"
          onAction={() => router.push('/(tabs)/explore')}
          testID="liked-courses-empty"
        />
      ) : (
        <FlatList
          key={`liked-${numColumns}`}
          data={gridData}
          numColumns={numColumns}
          keyExtractor={gridKeyExtractor}
          columnWrapperStyle={numColumns > 1 ? styles.columnGap : undefined}
          contentContainerStyle={styles.list}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          renderItem={renderLikedItem}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: SPACING.md,
    paddingBottom: SPACING.xxxl,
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
