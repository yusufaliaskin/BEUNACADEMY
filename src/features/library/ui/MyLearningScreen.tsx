import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { CourseProgress, CourseSummary, UserId } from '@/contracts/models';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { useLearnerCourses } from '@/features/courses/hooks/useCatalog';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { useTabBarInset } from '@/design-system/navigation';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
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

type LearningFilterTab = 'in_progress' | 'completed';
type LearningGridCell =
  | { readonly kind: 'entry'; readonly entry: MyLearningEntry }
  | { readonly kind: 'spacer'; readonly id: string };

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
  const numColumns = metrics.sizeClass === 'compact' ? 1 : 2;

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
      tabBarHeight={0}
      safeBottomInset={0}
      bottomInset="none"
      testID="tab-slot-my-learning"
    >
      <View style={styles.headerBlock}>
        <Header title="Öğrenimim" />

        <OfflineBanner visible={showOfflineBanner} testID="my-learning-offline-banner" />

        {canAccessPersonalData && accountId ? (
          <Segment
            options={[
              { value: 'in_progress', label: 'Devam Eden' },
              { value: 'completed', label: 'Tamamlanan' },
            ]}
            value={segment}
            onChange={setSegment}
            testID="my-learning-segment"
          />
        ) : null}
      </View>

      {isBootstrapping ? (
        <MyLearningSkeleton />
      ) : !canAccessPersonalData || !accountId ? (
        <View style={styles.guestWrap} testID="my-learning-guest-state">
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
        </View>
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
          key={`my-learning-cols-${numColumns}`}
          data={gridData}
          numColumns={numColumns}
          keyExtractor={(item) => (item.kind === 'entry' ? item.entry.course.id : item.id)}
          columnWrapperStyle={numColumns > 1 ? styles.columnRow : undefined}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: scrollBottomPadding },
          ]}
          renderItem={({ item }) => {
            if (item.kind === 'spacer') {
              return <View style={styles.gridCell} />;
            }
            const entry = item.entry;
            return (
              <View style={numColumns > 1 ? styles.gridCell : undefined}>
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
              </View>
            );
          }}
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
    flex: 1,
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
