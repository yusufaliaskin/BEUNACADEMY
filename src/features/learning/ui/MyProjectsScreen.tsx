import React from 'react';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { MiniProject } from '@/features/learning/data/localMiniProjectHttpRepository';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { Badge, EmptyState, ErrorState, Header, ListRow, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';

export function MyProjectsScreen() {
  const router = useRouter();
  const services = useOptionalAppServices();
  const { session } = useAuthGate();
  const repo = services?.miniProjects ?? null;
  const query = useQuery<readonly MiniProject[], AppError>({
    queryKey: ['mini-projects', 'mine', session?.user.id ?? null],
    enabled: Boolean(repo && session),
    queryFn: async () => {
      const result = await repo!.listMine();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const header = <Header title="Mini Projelerim" showBack onBack={() => router.back()} />;
  if (!repo || !session) {
    return <Screen scroll>{header}<EmptyState title="Giriş gerekli" description="Mini proje ilerlemeniz hesabınıza bağlıdır." icon="hammer-outline" /></Screen>;
  }

  return (
    <Screen scroll testID="my-projects-screen">
      {header}
      {query.isLoading ? <Skeleton height={120} /> : query.error ? (
        <ErrorState message={query.error.safeMessage} onRetry={() => void query.refetch()} />
      ) : query.data && query.data.length > 0 ? (
        <>
          {query.data.map((project) => (
            <ListRow
              key={project.id}
              title={project.title}
              subtitle={`${project.progress.checkedIndexes.length}/${project.checklist.length} adım · ${project.progress.completed ? 'Tamamlandı' : 'Devam ediyor'}`}
              trailing={<Badge label={project.progress.completed ? 'Bitti' : 'Devam'} tone={project.progress.completed ? 'success' : 'warning'} />}
              onPress={() => router.push(`/projects/${project.slug}` as never)}
            />
          ))}
          <Progress
            value={query.data.length === 0 ? 0 : Math.round((query.data.filter((project) => project.progress.completed).length * 100) / query.data.length)}
            label="Tamamlanan projeler"
            showPercent
          />
        </>
      ) : (
        <EmptyState title="Henüz proje yok" description="Bir kursun mini projelerine katıldığınızda ilerlemeniz burada görünür." icon="hammer-outline" />
      )}
      <Text variant="caption" tone="muted">
        Mini proje tamamlaması kendi beyanınıza dayanır; otomatik kod doğrulaması değildir.
      </Text>
    </Screen>
  );
}
