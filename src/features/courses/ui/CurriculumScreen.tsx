import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import type { AppError } from '@/contracts/errors';
import type { CourseModule, LessonSummary, UserId } from '@/contracts/models';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import type {
  LocalCurriculumDto,
  LocalCurriculumPort,
} from '@/features/learning/data/localCurriculumService';
import { useCourseDetail } from '@/features/courses/hooks/useCatalog';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { TR_STRINGS } from '@/localization';
import {
  Badge,
  EmptyState,
  ErrorState,
  Header,
  OfflineBanner,
  Progress,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import {
  getDefaultCatalogRepo,
  isOfflineError,
} from '@/features/discovery/ui/catalogUiHelpers';
import { ModuleAccordion } from './ModuleAccordion';

export interface CurriculumScreenProps {
  courseId: string;
  catalogRepo?: SupabaseCatalogRepository;
  publicCatalogRepo?: PublicCatalogRepository | null;
  /** Enrolled-course curriculum over the local authority; required for the local (non-Supabase) path. */
  localCurriculum?: LocalCurriculumPort | null;
  accountIdOverride?: UserId | null;
  isOffline?: boolean;
  pendingSyncCount?: number;
}

function RemoteCurriculumScreen({
  courseId,
  catalogRepo,
  accountIdOverride,
  isOffline = false,
  pendingSyncCount = 0,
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
        onBack={() => router.back()}
      />

      <OfflineBanner visible={showOfflineBanner} testID="curriculum-offline-banner" />

      {pendingSyncCount > 0 ? (
        <Badge
          label={TR_STRINGS.common.storedSyncPending}
          tone="warning"
          icon="time-outline"
        />
      ) : null}

      {detailQuery.isLoading ? (
        <View style={styles.list} testID="curriculum-loading-skeleton">
          <Skeleton height={64} />
          <Skeleton height={64} />
          <Skeleton height={64} />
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
function toAccordionModules(detail: LocalCurriculumDto): (CourseModule & { readonly lessons: readonly LessonSummary[] })[] {
  return detail.modules.map((module, index) => ({
    id: module.id,
    courseId: detail.course.id,
    name: module.title,
    description: module.description,
    position: module.position ?? index + 1,
    completionRequirement: 'none',
    lessons: module.lessons.map((lesson) => ({
      id: lesson.id,
      moduleId: module.id,
      title: lesson.title,
      type: 'reading',
      estimatedMinutes: null,
      objective: null,
      blocksVersion: 1,
      completionRule: 'view',
      preview: false,
      position: lesson.position,
      xpReward: 0,
    })),
  }));
}

interface LocalCurriculumScreenProps {
  readonly courseId: string;
  readonly localCurriculum: LocalCurriculumPort;
  readonly publicCatalog: PublicCatalogRepository | null;
  readonly accountIdOverride?: UserId | null;
  readonly isOffline?: boolean;
}

/**
 * Enrolled-course curriculum backed exclusively by `LocalCurriculumService`.
 * Legacy course-ID deep links are resolved to the local catalog course id once, then read
 * through the local authority; Supabase is never consulted on this path.
 */
function LocalCurriculumScreen({
  courseId,
  localCurriculum,
  publicCatalog,
  accountIdOverride,
  isOffline = false,
}: LocalCurriculumScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);
  const [gateVisible, setGateVisible] = useState(false);
  const [collapsedModuleIds, setCollapsedModuleIds] = useState<ReadonlySet<string>>(new Set());

  const curriculumQuery = useQuery<LocalCurriculumDto, AppError>({
    queryKey: ['account', accountId, 'local', 'curriculum', courseId],
    enabled: Boolean(accountId) && courseId.trim().length > 0,
    queryFn: async () => {
      const direct = await localCurriculum.getCurriculum(courseId);
      if (direct.ok) return direct.data;
      if (publicCatalog && direct.error.code === 'FORBIDDEN') {
        const resolved = await publicCatalog.getCourse(courseId);
        if (resolved.ok && resolved.data.id !== courseId) {
          const bySlug = await localCurriculum.getCurriculum(resolved.data.id);
          if (bySlug.ok) return bySlug.data;
          throw bySlug.error;
        }
      }
      throw direct.error;
    },
  });

  const detail = curriculumQuery.data;
  const modules = useMemo(() => (detail ? toAccordionModules(detail) : []), [detail]);

  const completion = useMemo(() => {
    if (!detail) return { percent: 0, completed: 0, total: 0 };
    const total = detail.modules.reduce((sum, module) => sum + module.lessons.length, 0);
    const completed = detail.completedLessonIds.length;
    return {
      percent: detail.progress.percent ?? (total > 0 ? Math.round((completed / total) * 100) : 0),
      completed,
      total,
    };
  }, [detail]);

  const activeLessonId = detail?.progress.lastLessonId ?? detail?.lastLesson?.id ?? null;

  const handleToggleModule = (moduleId: string) => {
    setCollapsedModuleIds((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });
  };

  const openLesson = (lesson: LessonSummary) => {
    if (!detail) return;
    router.push({ pathname: '/lesson/[id]', params: { id: lesson.id, courseId: detail.course.id } });
  };

  const showOfflineBanner =
    isOffline || Boolean(session?.isOfflineCached) || isOfflineError(curriculumQuery.error);

  return (
    <Screen scroll maxWidth="reading" testID="curriculum-screen">
      <Header
        title="Müfredat"
        subtitle={detail?.course.title}
        showBack
        onBack={() => router.back()}
      />
      <OfflineBanner visible={showOfflineBanner} testID="curriculum-offline-banner" />

      {!accountId ? (
        <EmptyState
          title="Müfredatı görmek için giriş yapın"
          description="Modül ve ders listesi, tamamlanma durumunuz ve kaldığınız ders hesabınıza bağlıdır."
          icon="lock-closed-outline"
          actionLabel="Giriş Yap"
          onAction={() => setGateVisible(true)}
          testID="curriculum-guest-state"
        />
      ) : curriculumQuery.isLoading ? (
        <View style={styles.list} testID="curriculum-loading-skeleton">
          <Skeleton height={64} />
          <Skeleton height={64} />
          <Skeleton height={64} />
        </View>
      ) : curriculumQuery.error ? (
        <ErrorState
          message={curriculumQuery.error.safeMessage || TR_STRINGS.common.errorFallback}
          onRetry={() => void curriculumQuery.refetch()}
          testID="curriculum-error-state"
        />
      ) : !detail || modules.length === 0 ? (
        <EmptyState
          title="Müfredat bulunamadı"
          description="Bu kurs için henüz modül ve ders eklenmemiştir."
          icon="list-outline"
          testID="curriculum-empty-state"
        />
      ) : (
        <>
          <View style={styles.progressBlock} testID="local-curriculum-progress">
            <Progress value={completion.percent} label="İlerleme" showPercent testID="curriculum-progress-bar" />
            <Text variant="caption" tone="secondary" testID="curriculum-progress-summary">
              {completion.completed} / {completion.total} ders tamamlandı
            </Text>
            {detail.lastLesson ? (
              <Text variant="caption" tone="secondary" testID="curriculum-last-lesson">
                Kaldığınız ders: {detail.lastLesson.title}
              </Text>
            ) : null}
          </View>
          <View style={styles.list} testID="local-curriculum-list">
            {modules.map((mod, idx) => (
              <ModuleAccordion
                key={mod.id}
                index={idx + 1}
                module={mod}
                expanded={!collapsedModuleIds.has(mod.id)}
                onToggle={() => handleToggleModule(mod.id)}
                isEnrolled
                completedLessonIds={detail.completedLessonIds}
                activeLessonId={activeLessonId}
                onLessonPress={openLesson}
                testID={`curriculum-module-${mod.id}`}
              />
            ))}
          </View>
        </>
      )}

      <GuestAuthSheet
        visible={gateVisible}
        onClose={() => setGateVisible(false)}
        title="Müfredatı açmak için giriş yapın"
        message="Modül ve ders listesini, tamamlanma durumunuzu ve kaldığınız dersi görmek için giriş yapın."
        pendingPath={`/course/${courseId}/curriculum`}
        testID="curriculum-auth-sheet"
      />
    </Screen>
  );
}

export function CurriculumScreen(props: CurriculumScreenProps) {
  const services = useOptionalAppServices();
  const localCurriculum =
    props.localCurriculum !== undefined ? props.localCurriculum : (services?.localCurriculum ?? null);
  if (localCurriculum) {
    const publicCatalog = props.publicCatalogRepo ?? services?.publicCatalog ?? null;
    return (
      <LocalCurriculumScreen
        key={props.courseId}
        courseId={props.courseId}
        localCurriculum={localCurriculum}
        publicCatalog={publicCatalog}
        accountIdOverride={props.accountIdOverride}
        isOffline={props.isOffline}
      />
    );
  }
  return <RemoteCurriculumScreen {...props} />;
}

const styles = StyleSheet.create({
  list: {
    gap: SPACING.md,
  },
  progressBlock: {
    gap: SPACING.xs,
    marginBottom: SPACING.md,
  },
});