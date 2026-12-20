import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import type { CourseProgress, CourseSummary, UserId } from '@/contracts/models';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { useLearnerCourses } from '@/features/courses/hooks/useCatalog';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { useTabBarInset } from '@/design-system/navigation';
import { useMeasuredGridColumns, useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  OfflineBanner,
  Screen,
  Segment,
  Text,
} from '@/design-system/primitives';
import { MyLearningSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import { CourseCard } from '@/design-system/learning';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { StaggeredListEntrance, useContentRevealMotion } from '@/design-system/motion';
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
}

type LearningFilterTab = 'in_progress' | 'not_started' | 'completed';
type LearningGridCell =
  | { readonly kind: 'entry'; readonly entry: MyLearningEntry }
  | { readonly kind: 'spacer'; readonly id: string };

function getLearningStage(progress: CourseProgress): LearningFilterTab {
  if (progress.completedAt) return 'completed';
  return progress.lastActivityAt || progress.percent > 0 || progress.completedLessons > 0 || progress.completedModules > 0
    ? 'in_progress'
    : 'not_started';
}

const emptyTitles: Record<LearningFilterTab, string> = {
  in_progress: 'Henüz devam eden eğitiminiz yok',
  not_started: 'Başlamadığınız bir eğitim yok',
  completed: 'Henüz tamamlanan eğitiminiz yok',
};

export function MyLearningScreen({
  catalogRepo,
  accountIdOverride,
  learningEntries,
  isOffline = false,
}: MyLearningScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const { accountId: scopedAccountId, isBootstrapping, canAccessPersonalData, isOfflineCached } =
    usePersonalAccountScope(accountIdOverride);
  const accountId = canAccessPersonalData ? scopedAccountId : null;
  const { scrollBottomPadding } = useTabBarInset();
  const metrics = useWindowSizeClass();
  const { columns: numColumns, onLayout: onContentLayout } = useMeasuredGridColumns(
    metrics.isCompact ? 1 : metrics.isExpandedOrLarger ? 3 : 2, metrics.fontScale,
  );

  const appServices = useOptionalAppServices();
  const resolvedCatalogRepo = useMemo(
    () => catalogRepo ?? appServices?.catalog ?? getDefaultCatalogRepo(),
    [catalogRepo, appServices],
  );
  const [segment, setSegment] = useState<LearningFilterTab>('in_progress');
  const online = useOnlineStatus();
  const coursesQuery = useLearnerCourses(
    resolvedCatalogRepo,
    accountId,
    segment === 'completed',
    canAccessPersonalData && learningEntries === undefined,
  );
  const showMyLearningSkeleton = useDelayedLoading(coursesQuery.isLoading);

  const scopedEntries = useMemo(() => {
    if (!accountId) return [];
    const entries = (learningEntries ?? coursesQuery.data?.pages.flatMap((page) => page.items) ?? []).filter((entry) => entry.progress.profileId === accountId);
    return [...new Map(entries.map((entry) => [entry.course.id, entry])).values()];
  }, [learningEntries, coursesQuery.data, accountId]);

  const filteredEntries = useMemo(
    () => scopedEntries.filter((entry) => getLearningStage(entry.progress) === segment),
    [scopedEntries, segment],
  );

  const gridData: readonly LearningGridCell[] = useMemo(() => {
    const cells: LearningGridCell[] = filteredEntries.map((entry) => ({ kind: 'entry', entry }));
    if (numColumns > 1 && cells.length > 0) {
      const rem = cells.length % numColumns;
      if (rem !== 0) {
        for (let i = 0; i < numColumns - rem; i += 1) {
          cells.push({ kind: 'spacer', id: `spacer-${i}` });
        }
      }
    }
    return cells;
  }, [filteredEntries, numColumns]);

  const showOfflineBanner = canAccessPersonalData && (!online
    ? scopedEntries.length > 0
    : isOffline || isOfflineCached || isOfflineError(coursesQuery.error));

  const handleOpenEntry = useCallback((entry: MyLearningEntry) => {
    if (entry.progress.completedAt) {
      router.push({ pathname: '/course/[id]/completed', params: { id: entry.course.id } });
    } else if (entry.progress.lastLessonId) {
      router.push({ pathname: '/lesson/[id]', params: { id: entry.progress.lastLessonId, courseId: entry.course.id } });
    } else {
      router.push(`/course/${entry.course.id}`);
    }
  }, [router]);

  const gridKeyExtractor = useCallback(
    (item: (typeof gridData)[number]) => (item.kind === 'entry' ? item.entry.course.id : item.id),
    [],
  );

  const renderGridItem = useCallback(
    ({ item, index }: { item: (typeof gridData)[number]; index: number }) => {
      if (item.kind === 'spacer') {
        return <View style={styles.gridCell} />;
      }
      const entry = item.entry;
      return (
        <StaggeredListEntrance index={index} style={numColumns > 1 ? styles.gridCell : undefined}>
          <CourseCard
            courseId={entry.course.id}
            variant={numColumns > 1 ? 'grid' : 'list'}
            title={entry.course.title}
            categoryName={entry.lastLessonTitle ?? entry.course.category?.name}
            coverUrl={entry.course.coverUrl}
            lessonCount={entry.course.lessonCount}
            estimatedMinutes={entry.course.estimatedMinutes}
            progressPercent={entry.progress.percent}
            onPress={() => handleOpenEntry(entry)}
            testID={`my-learning-course-${entry.course.id}`}
          />
        </StaggeredListEntrance>
      );
    },
    [numColumns, handleOpenEntry],
  );

  const contentReveal = useContentRevealMotion({ active: !isBootstrapping && !coursesQuery.isLoading });

  return (
    <Screen
      scroll={false}
      tabBarHeight={0}
      safeBottomInset={0}
      bottomInset="none"
      testID="tab-slot-my-learning"
    >
      <Animated.View onLayout={onContentLayout} style={[contentReveal.animatedStyle, { flex: 1 }]}>
      <View style={styles.headerBlock}>
        <Header title="Öğrenimlerim" />

        <OfflineBanner visible={showOfflineBanner} testID="my-learning-offline-banner" />

        {canAccessPersonalData && accountId ? (
          <Segment
            options={[
              { value: 'in_progress', label: 'Devam Eden' },
              { value: 'not_started', label: 'Başlanmamış' },
              { value: 'completed', label: 'Tamamlanan' },
            ]}
            value={segment}
            onChange={setSegment}
            wrap
            testID="my-learning-segment"
          />
        ) : null}
      </View>

      {isBootstrapping ? (
        <MyLearningSkeleton />
      ) : !canAccessPersonalData || !accountId ? (
        <ScrollView contentContainerStyle={[styles.guestWrap, { paddingBottom: scrollBottomPadding }]} testID="my-learning-guest-state">
          <Card style={styles.guestCard}>
            <View style={[styles.guestIconBadge, { backgroundColor: colors.brand.soft }]}>
              <Icon name="book-outline" size={28} color={colors.brand.primary} />
            </View>
            <Text variant="sectionTitle" align="center">Devam etmek için giriş yapın</Text>
            <Text variant="body" tone="secondary" align="center">
              Öğrenimlerinizi görmek için oturum açın.
            </Text>
            <View style={styles.guestActions}>
              <Button
                label="Giriş Yap"
                variant="primary"
                size="lg"
                fullWidth
                onPress={() => router.push('/(auth)/login')}
                testID="my-learning-guest-signin"
              />
              <Button
                label="Hesap Oluştur"
                variant="secondary"
                size="lg"
                fullWidth
                onPress={() => router.push('/(auth)/register')}
                testID="my-learning-guest-register"
              />
              <Button
                label={TR_STRINGS.learning.exploreCourses}
                variant="ghost"
                size="md"
                fullWidth
                onPress={() => router.push('/(tabs)/explore')}
                testID="my-learning-guest-explore"
              />
            </View>
          </Card>
        </ScrollView>
      ) : !online && scopedEntries.length === 0 && coursesQuery.data === undefined ? (
        <ErrorState
          message="İnternet bağlantısı yok. Bağlantı kurulduğunda öğrenimleriniz yeniden yüklenecek."
          onRetry={() => {
            void coursesQuery.refetch();
          }}
          testID="my-learning-offline-state"
        />
      ) : learningEntries === undefined && showMyLearningSkeleton && scopedEntries.length === 0 && coursesQuery.data === undefined ? (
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
          key={`my-learning-cols-${numColumns}`}
          data={gridData}
          numColumns={numColumns}
          keyExtractor={gridKeyExtractor}
          columnWrapperStyle={numColumns > 1 ? styles.columnRow : undefined}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: scrollBottomPadding },
          ]}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          renderItem={renderGridItem}
          ListEmptyComponent={
            coursesQuery.hasNextPage ? (
              <EmptyState
                title="Bu sayfada eğitim yok"
                description="Seçili duruma uyan eğitim bu sayfada bulunmuyor."
                icon="book-outline"
              />
            ) : (
              <EmptyState
                title={emptyTitles[segment]}
                description={segment === 'completed' ? 'Tamamladığınız eğitimler burada listelenir.' : undefined}
                icon="book-outline"
                actionLabel={TR_STRINGS.learning.exploreCourses}
                onAction={() => router.push('/(tabs)/explore')}
                testID="my-learning-empty-state"
              />
            )
          }
          ListFooterComponent={
            <View style={styles.listContent}>
              {coursesQuery.hasNextPage ? (
                <Button label="Daha fazla göster" onPress={() => void coursesQuery.fetchNextPage()} loading={coursesQuery.isFetchingNextPage} />
              ) : null}
              <Button label="Öğrenme Geçmişi" variant="secondary" leadingIcon="time-outline" onPress={() => router.push('/settings/history')} />
            </View>
          }
        />
      )}
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerBlock: {
    gap: SPACING.md,
  },
  columnRow: {
    gap: SPACING.md,
  },
  gridCell: {
    flex: 1,
    minWidth: 0,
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
