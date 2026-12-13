import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { AppError } from '@/contracts/errors';
import type { MiniProject } from '@/features/learning/domain/studentExtrasTypes';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { Badge, Card, EmptyState, ErrorState, Header, ListRow, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { RADIUS, SPACING } from '@/design-system/tokens';

export function MyProjectsScreen() {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const services = useOptionalAppServices();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const repo = services?.miniProjects ?? null;
  const query = useQuery<readonly MiniProject[], AppError>({
    queryKey: ['account', accountId ?? 'anonymous', 'mini-projects', 'mine'],
    enabled: Boolean(repo && canAccessPersonalData && accountId),
    queryFn: async () => {
      const result = await repo!.listMine();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const showProjectsSkeleton = useDelayedLoading(query.isLoading);

  const header = <Header title="Mini Projelerim" centerTitle showBack onBack={() => safeBack(router, '/(tabs)/my-learning')} />;
  if (!repo || !canAccessPersonalData || !accountId) {
    return (
      <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} testID="my-projects-screen">
        {header}
        <EmptyState title="Giriş gerekli" description="Mini proje ilerlemeniz hesabınıza bağlıdır." icon="hammer-outline" />
      </Screen>
    );
  }

  const projects = query.data ?? [];
  const completedCount = projects.filter((project) => project.progress.completed).length;
  const completionPercent = projects.length === 0 ? 0 : Math.round((completedCount * 100) / projects.length);

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} testID="my-projects-screen">
      {header}
      {showProjectsSkeleton ? (
        <View style={styles.list}>
          <Skeleton height={88} radius={RADIUS.card} />
          <Skeleton height={76} radius={RADIUS.row} />
          <Skeleton height={76} radius={RADIUS.row} />
        </View>
      ) : query.error ? (
        <ErrorState message={query.error.safeMessage} onRetry={() => void query.refetch()} />
      ) : projects.length > 0 ? (
        <>
          <Card elevated style={styles.summaryCard}>
            <View style={styles.rowBetween}>
              <Text variant="cardTitle">Genel İlerleme</Text>
              <Badge label={`${completedCount}/${projects.length} tamamlandı`} tone={completedCount === projects.length ? 'success' : 'accent'} />
            </View>
            <Progress value={completionPercent} label="Tamamlanan projeler" showPercent />
          </Card>
          <View style={styles.list}>
            {projects.map((project) => (
              <ListRow
                key={project.id}
                title={project.title}
                subtitle={`${project.progress.checkedIndexes.length}/${project.checklist.length} adım · ${project.progress.completed ? 'Tamamlandı' : 'Devam ediyor'}`}
                trailing={<Badge label={project.progress.completed ? 'Bitti' : 'Devam'} tone={project.progress.completed ? 'success' : 'warning'} />}
                onPress={() => router.push(`/projects/${project.slug}` as never)}
              />
            ))}
          </View>
        </>
      ) : (
        <EmptyState
          title="Henüz proje yok"
          description="Bir kursun mini projelerine katıldığınızda ilerlemeniz burada görünür."
          icon="hammer-outline"
        />
      )}
      <Text variant="caption" tone="muted">
        Mini proje tamamlaması kendi beyanınıza dayanır; otomatik kod doğrulaması değildir.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  summaryCard: { gap: SPACING.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  list: { gap: SPACING.sm },
});
