import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { AppError } from '@/contracts/errors';
import type { MiniProject } from '@/features/learning/domain/studentExtrasTypes';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { Badge, Card, EmptyState, ErrorState, Header, Icon, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

const LEVELS: Record<string, string> = { beginner: 'Başlangıç', intermediate: 'Orta', advanced: 'İleri seviye' };

function progressPercent(project: MiniProject): number {
  if (project.checklist.length === 0) return 0;
  return Math.round((project.progress.checkedIndexes.length * 100) / project.checklist.length);
}

export function ProjectListScreen({ courseId }: { courseId: string }) {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const metrics = useWindowSizeClass();
  const services = useOptionalAppServices();
  const repo = services?.miniProjects ?? null;
  const isTablet = metrics.isMediumOrLarger;

  const query = useQuery<readonly MiniProject[], AppError>({
    queryKey: ['mini-projects', 'course', courseId],
    enabled: Boolean(repo && courseId),
    queryFn: async () => {
      const result = await repo!.listForCourse(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const showProjectsSkeleton = useDelayedLoading(query.isLoading);

  const header = (
    <Header
      title="Mini Projeler"
      subtitle="Rehberli uygulamalı çalışmalar"
      centerTitle
      showBack
      onBack={() => safeBack(router, { pathname: '/course/[id]', params: { id: courseId } })}
    />
  );

  if (!repo) {
    return (
      <Screen scroll safeBottomInset={safeBottomInset} testID="project-list-screen">
        {header}
        <EmptyState title="Mini projeler kullanılamıyor" description="Bağlantı sağlandığında projeler burada listelenir." icon="hammer-outline" />
      </Screen>
    );
  }

  const projects = query.data ?? [];
  const pairs: [MiniProject, MiniProject | null][] = [];
  if (isTablet) {
    for (let i = 0; i < projects.length; i += 2) {
      pairs.push([projects[i]!, projects[i + 1] ?? null]);
    }
  }

  const renderProjectCard = (project: MiniProject) => (
    <Pressable
      key={project.id}
      testID={`project-card-${project.slug}`}
      accessibilityRole="button"
      accessibilityLabel={Platform.OS === 'web' ? undefined : `${project.title} projesini aç`}
      onPress={() => router.push(`/projects/${project.slug}` as never)}
      style={({ pressed }) => [styles.pressableCard, { opacity: pressed ? 0.88 : 1 }]}
    >
      <Card elevated style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.badgeGroup}>
            <Badge label={LEVELS[project.level] ?? project.level} tone="neutral" />
            {project.progress.completed ? (
              <Badge label="Tamamlandı" tone="success" icon="checkmark-circle" />
            ) : null}
          </View>
          <Text variant="caption" tone="secondary" tabular>~{project.estimatedMinutes} dk</Text>
        </View>
        <View style={styles.cardBody}>
          <Text variant="cardTitle">{project.title}</Text>
          <Text variant="bodySmall" tone="secondary" numberOfLines={3}>{project.description}</Text>
        </View>
        <View style={styles.progressRow}>
          <View style={styles.flex1}>
            <Progress value={progressPercent(project)} label="Kontrol listesi" showPercent />
          </View>
          <Icon name="chevron-forward" size={20} tone="muted" />
        </View>
      </Card>
    </Pressable>
  );

  return (
    <Screen scroll safeBottomInset={safeBottomInset} testID="project-list-screen">
      {header}
      {showProjectsSkeleton ? (
        <View style={styles.stack}>
          <Skeleton height={156} radius={RADIUS.card} />
          <Skeleton height={156} radius={RADIUS.card} />
        </View>
      ) : query.error ? (
        <ErrorState message={query.error.safeMessage} onRetry={() => void query.refetch()} />
      ) : projects.length > 0 ? (
        <View style={styles.stack}>
          {isTablet
            ? pairs.map(([left, right]) => (
                <View key={left.id} style={styles.gridRow}>
                  <View style={styles.gridCell}>{renderProjectCard(left)}</View>
                  <View style={styles.gridCell}>{right ? renderProjectCard(right) : null}</View>
                </View>
              ))
            : projects.map(renderProjectCard)}
        </View>
      ) : (
        <EmptyState title="Mini proje yok" description="Bu kurs için henüz yayınlanmış mini proje bulunmuyor." icon="hammer-outline" />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACING.md },
  gridRow: { flexDirection: 'row', gap: SPACING.md, alignItems: 'stretch' },
  gridCell: { flex: 1, minWidth: 0 },
  pressableCard: { flex: 1 },
  card: { flex: 1, gap: SPACING.sm, justifyContent: 'space-between' },
  cardBody: { gap: SPACING.xs, flex: 1 },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  badgeGroup: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs, alignItems: 'center' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.xs },
  flex1: { flex: 1, minWidth: 0 },
});
