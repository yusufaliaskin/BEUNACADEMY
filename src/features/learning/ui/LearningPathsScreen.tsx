import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { LearningPathSummary, MyLearningPath } from '@/features/learning/domain/studentExtrasTypes';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { Badge, Button, Card, EmptyState, ErrorState, Header, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

const LEVEL_LABELS: Record<LearningPathSummary['level'], string> = {
  beginner: 'Başlangıç',
  intermediate: 'Orta',
  advanced: 'İleri seviye',
};

function minutesLabel(minutes: number): string {
  if (minutes <= 0) return '—';
  const hours = Math.round(minutes / 60);
  return hours > 0 ? `~${hours} saat` : `~${minutes} dk`;
}

export function LearningPathsScreen() {
  const router = useRouter();
  const services = useOptionalAppServices();
  const { session } = useAuthGate();
  const repo = services?.learningPaths ?? null;

  const pathsQuery = useQuery<readonly LearningPathSummary[], AppError>({
    queryKey: ['learning-paths', 'public'],
    enabled: Boolean(repo),
    queryFn: async () => {
      const result = await repo!.list();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const mineQuery = useQuery<readonly MyLearningPath[], AppError>({
    queryKey: ['learning-paths', 'mine', session?.user.id ?? null],
    enabled: Boolean(repo && session),
    queryFn: async () => {
      const result = await repo!.listMine();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const header = <Header title="Öğrenme Yolları" subtitle="Kursları sıralı bir yolculuğa dönüştürün" showBack onBack={() => router.back()} />;

  if (!repo) {
    return (
      <Screen scroll testID="learning-paths-screen">
        {header}
        <EmptyState
          title="Öğrenme yolları bu ortamda kapalı"
          description="Yerel geliştirme backend'i etkinleştirildiğinde yollar burada listelenir."
          icon="map-outline"
        />
      </Screen>
    );
  }

  const openPath = (path: LearningPathSummary) => router.push(`/learning-paths/${path.slug}` as never);

  return (
    <Screen scroll testID="learning-paths-screen">
      {header}

      {mineQuery.data && mineQuery.data.length > 0 ? (
        <View style={styles.section}>
          <Text variant="sectionTitle">Yollarım</Text>
          <Card>
            {mineQuery.data.map((path) => (
              <View key={path.id} style={styles.mineRow}>
                <View style={styles.flex1}>
                  <Text variant="cardTitle" numberOfLines={1}>{path.title}</Text>
                  <Text variant="caption" tone="secondary">
                    {`${path.completedCourses}/${path.courseCount} kurs · %${path.percent}`}
                  </Text>
                  <Progress value={path.percent} testID={`learning-path-mine-progress-${path.id}`} />
                </View>
                <Button label="Devam" variant="secondary" size="md" onPress={() => openPath(path)} />
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      {pathsQuery.isLoading ? (
        <View style={styles.section}>
          <Skeleton height={140} />
          <Skeleton height={140} />
        </View>
      ) : pathsQuery.error ? (
        <ErrorState message={pathsQuery.error.safeMessage} onRetry={() => void pathsQuery.refetch()} />
      ) : pathsQuery.data && pathsQuery.data.length > 0 ? (
        <View style={styles.section}>
          {pathsQuery.data.map((path) => (
            <Card key={path.id} style={styles.card} testID={`learning-path-card-${path.slug}`}>
              <View style={styles.rowBetween}>
                <Badge label="Öğrenme yolu" tone="accent" icon="map-outline" />
                <Badge label={LEVEL_LABELS[path.level]} tone="neutral" />
              </View>
              <Text variant="cardTitle">{path.title}</Text>
              <Text variant="body" tone="secondary" numberOfLines={2}>{path.subtitle}</Text>
              <Text variant="caption" tone="muted">
                {`${path.courseCount} kurs · ${minutesLabel(path.estimatedMinutes)}`}
              </Text>
              <Button
                label={path.enrolled ? 'Yoluna devam et' : 'Yolu incele'}
                variant="primary"
                size="md"
                fullWidth
                onPress={() => openPath(path)}
              />
            </Card>
          ))}
        </View>
      ) : (
        <EmptyState
          title="Yayınlanmış öğrenme yolu yok"
          description="Yayınlanmış kurslardan oluşturulan yollar burada görünür."
          icon="map-outline"
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.md },
  card: { gap: SPACING.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  mineRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  flex1: { flex: 1 },
});
