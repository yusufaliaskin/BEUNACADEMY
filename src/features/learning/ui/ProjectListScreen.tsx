import React from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { MiniProject } from '@/features/learning/data/localMiniProjectHttpRepository';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { Badge, Card, EmptyState, ErrorState, Header, Icon, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

const LEVELS: Record<string, string> = { beginner: 'Başlangıç', intermediate: 'Orta', advanced: 'İleri' };

function progressPercent(project: MiniProject): number {
  if (project.checklist.length === 0) return 0;
  return Math.round((project.progress.checkedIndexes.length * 100) / project.checklist.length);
}

export function ProjectListScreen({ courseId }: { courseId: string }) {
  const router = useRouter();
  const services = useOptionalAppServices();
  const repo = services?.miniProjects ?? null;
  const query = useQuery<readonly MiniProject[], AppError>({
    queryKey: ['mini-projects', 'course', courseId],
    enabled: Boolean(repo && courseId),
    queryFn: async () => {
      const result = await repo!.listForCourse(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const header = <Header title="Mini Projeler" subtitle="Rehberli uygulamalı çalışmalar" showBack onBack={() => router.back()} />;

  if (!repo) {
    return (
      <Screen scroll>
        {header}
        <EmptyState title="Mini projeler kapalı" description="Yerel geliştirme backend'i etkinleştirildiğinde projeler listelenir." icon="hammer-outline" />
      </Screen>
    );
  }

  return (
    <Screen scroll testID="project-list-screen">
      {header}
      {query.isLoading ? <Skeleton height={120} /> : query.error ? (
        <ErrorState message={query.error.safeMessage} onRetry={() => void query.refetch()} />
      ) : query.data && query.data.length > 0 ? (
        <View style={{ gap: SPACING.md }}>
          {query.data.map((project) => (
            <Pressable
              key={project.id}
              testID={`project-card-${project.slug}`}
              accessibilityRole="button"
              accessibilityLabel={`${project.title} projesini aç`}
              onPress={() => router.push(`/projects/${project.slug}` as never)}
              style={({ pressed }) => ({ opacity: pressed ? 0.88 : 1 })}
            >
              <Card style={{ gap: SPACING.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm }}>
                  <Badge label={LEVELS[project.level] ?? project.level} tone="neutral" />
                  <Text variant="caption" tone="secondary">~{project.estimatedMinutes} dk</Text>
                </View>
                <Text variant="cardTitle">{project.title}</Text>
                <Text variant="body" tone="secondary" numberOfLines={3}>{project.description}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
                  <View style={{ flex: 1 }}>
                    <Progress value={progressPercent(project)} label="Kontrol listesi" showPercent />
                  </View>
                  <Icon name="chevron-forward" size={20} tone="muted" />
                </View>
              </Card>
            </Pressable>
          ))}
        </View>
      ) : (
        <EmptyState title="Mini proje yok" description="Bu kurs için henüz yayınlanmış mini proje bulunmuyor." icon="hammer-outline" />
      )}
    </Screen>
  );
}
