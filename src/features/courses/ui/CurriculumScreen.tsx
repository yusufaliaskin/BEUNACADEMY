import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { LessonSummary, UserId } from '@/contracts/models';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import { useCourseDetail } from '@/features/courses/hooks/useCatalog';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { TR_STRINGS } from '@/localization';
import {
  Card,
  EmptyState,
  ErrorState,
  Header,
  OfflineBanner,
  Progress,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import {
  getDefaultCatalogRepo,
  isOfflineError,
} from '@/features/discovery/ui/catalogUiHelpers';
import { ModuleAccordion } from './ModuleAccordion';

export interface CurriculumScreenProps {
  courseId: string;
  catalogRepo?: SupabaseCatalogRepository;
  publicCatalogRepo?: PublicCatalogRepository | null;
  accountIdOverride?: UserId | null;
  isOffline?: boolean;
}

function RemoteCurriculumScreen({
  courseId,
  catalogRepo,
  accountIdOverride,
  isOffline = false,
}: CurriculumScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);

  const appServices = useOptionalAppServices();
  const resolvedCatalogRepo = useMemo(
    () => catalogRepo ?? appServices?.catalog ?? getDefaultCatalogRepo(),
    [catalogRepo, appServices],
  );
  const detailQuery = useCourseDetail(resolvedCatalogRepo, accountId, courseId);
  const showDetailSkeleton = useDelayedLoading(detailQuery.isLoading);

  const [collapsedModuleIds, setCollapsedModuleIds] = useState<ReadonlySet<string>>(new Set());

  const detail = detailQuery.data;
  const showOfflineBanner =
    isOffline || Boolean(session?.isOfflineCached) || isOfflineError(detailQuery.error);

  const handleToggleModule = (moduleId: string) => {
    setCollapsedModuleIds((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) {
        next.delete(moduleId);
      } else {
        next.add(moduleId);
      }
      return next;
    });
  };

  const handleLessonPress = (lesson: LessonSummary) => {
    router.push({ pathname: '/lesson/[id]', params: { id: lesson.id, courseId: detail?.course.id ?? courseId } });
  };

  return (
    <Screen scroll maxWidth="reading" testID="curriculum-screen">
      <Header
        title="Müfredat"
        subtitle={detail?.course.title}
        showBack
        onBack={() => safeBack(router, { pathname: '/course/[id]', params: { id: courseId } })}
      />

      <OfflineBanner visible={showOfflineBanner} testID="curriculum-offline-banner" />

      {showDetailSkeleton ? (
        <View style={styles.list} testID="curriculum-loading-skeleton">
          <Skeleton height={72} radius={RADIUS.row} />
          <Skeleton height={72} radius={RADIUS.row} />
          <Skeleton height={72} radius={RADIUS.row} />
        </View>
      ) : detailQuery.error ? (
        <ErrorState
          message={detailQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => {
            void detailQuery.refetch();
          }}
          testID="curriculum-error-state"
        />
      ) : !detail || detail.modules.length === 0 ? (
        <EmptyState
          title="Müfredat bulunamadı"
          description="Bu kurs için henüz modül ve ders eklenmemiştir."
          icon="list-outline"
          testID="curriculum-empty-state"
        />
      ) : (
        <View style={styles.list}>
          {detail.enrollment && detail.progress ? (
            <Card style={styles.progressCard}>
              <Progress value={detail.progress.percent} showPercent label="Kurs İlerlemesi" />
              {detail.progress.totalLessons > 0 ? (
                <Text variant="bodySmall" tone="secondary" tabular>
                  {detail.progress.completedLessons}/{detail.progress.totalLessons} ders tamamlandı
                </Text>
              ) : null}
            </Card>
          ) : null}
          {detail.modules.map((mod, idx) => (
            <ModuleAccordion
              key={mod.id}
              index={idx + 1}
              module={mod}
              expanded={!collapsedModuleIds.has(mod.id)}
              onToggle={() => handleToggleModule(mod.id)}
              isEnrolled={Boolean(detail.enrollment)}
              completedLessonIds={detail.completedLessonIds}
              activeLessonId={detail.progress?.lastLessonId}
              onLessonPress={handleLessonPress}
              testID={`curriculum-module-${mod.id}`}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

/** Maps the local curriculum projection onto the existing module accordion UI. */
export function CurriculumScreen(props: CurriculumScreenProps) {
  return <RemoteCurriculumScreen {...props} />;
}

const styles = StyleSheet.create({
  list: {
    gap: SPACING.md,
    paddingBottom: SPACING.lg,
  },
  progressCard: {
    gap: SPACING.sm,
  },
});
