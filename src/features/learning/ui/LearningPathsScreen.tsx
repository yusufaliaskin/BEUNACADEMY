import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { AppError } from '@/contracts/errors';
import type { LearningPathSummary, MyLearningPath } from '@/features/learning/domain/studentExtrasTypes';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { Badge, Button, Card, Divider, EmptyState, ErrorState, Header, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { AdaptiveSplitView } from '@/design-system/layout/AdaptiveSplitView';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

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
  const safeBottomInset = useSafeBottomInset();
  const metrics = useWindowSizeClass();
  const services = useOptionalAppServices();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const repo = services?.learningPaths ?? null;
  const isTablet = metrics.sizeClass !== 'compact';
  const isCompactPhone = metrics.width < 360;
  const pathColumns = metrics.sizeClass === 'expanded' || metrics.sizeClass === 'large' ? 3
    : isTablet ? 2
    : 1;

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
    queryKey: ['account', accountId ?? 'anonymous', 'learning-paths', 'mine'],
    enabled: Boolean(repo && canAccessPersonalData && accountId),
    queryFn: async () => {
      const result = await repo!.listMine();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const showPathsSkeleton = useDelayedLoading(pathsQuery.isLoading);

  const header = (
    <Header
      title="Öğrenme Yolları"
      subtitle="Kursları sıralı bir yolculuğa dönüştürün"
      centerTitle
      showBack
      onBack={() => safeBack(router, '/(tabs)/my-learning')}
    />
  );

  if (!repo) {
    return (
      <Screen scroll safeBottomInset={safeBottomInset} testID="learning-paths-screen">
        {header}
        <EmptyState
          title="Öğrenme yolları kullanılamıyor"
          description="Bağlantı sağlandığında yollar burada listelenir."
          icon="map-outline"
        />
      </Screen>
    );
  }

  const openPath = (path: LearningPathSummary) => router.push(`/learning-paths/${path.slug}` as never);

  const renderPathCard = (path: LearningPathSummary) => (
    <Card key={path.id} elevated style={styles.card} testID={`learning-path-card-${path.slug}`}>
      <View style={styles.rowBetween}>
        <Badge label="Öğrenme yolu" tone="accent" icon="map-outline" />
        <Badge label={LEVEL_LABELS[path.level]} tone="neutral" />
      </View>
      <View style={styles.cardBody}>
        <Text variant="cardTitle">{path.title}</Text>
        <Text variant="bodySmall" tone="secondary">{path.subtitle}</Text>
        <Text variant="metadata" tone="secondary" tabular>
          {`${path.courseCount} kurs · ${minutesLabel(path.estimatedMinutes)}`}
        </Text>
      </View>
      <View style={styles.cardFooter}>
        <Button
          label={path.enrolled ? 'Yoluna devam et' : 'Yolu incele'}
          variant="primary"
          size="md"
          fullWidth
          trailingIcon="chevron-forward"
          onPress={() => openPath(path)}
        />
      </View>
    </Card>
  );

  const paths = pathsQuery.data ?? [];
  const pathGroups: LearningPathSummary[][] = [];
  if (pathColumns > 1) {
    for (let i = 0; i < paths.length; i += pathColumns) {
      pathGroups.push(paths.slice(i, i + pathColumns));
    }
  }

  const hasEnrolled = Boolean(mineQuery.data && mineQuery.data.length > 0);
  const useSplit = metrics.isExpandedOrLarger && hasEnrolled;
  const mineError = mineQuery.error ? (
    <ErrorState message={mineQuery.error.safeMessage} onRetry={() => void mineQuery.refetch()} />
  ) : null;

  const enrolledPane = hasEnrolled ? (
    <View style={styles.splitMaster}>
      <Text variant="sectionTitle">Yollarım</Text>
      {mineError}
      <Card elevated style={styles.mineCard}>
        {mineQuery.data!.map((path, index) => (
          <React.Fragment key={path.id}>
            {index > 0 ? <Divider /> : null}
            <View style={[styles.mineRow, isCompactPhone && styles.mineRowCompact]}>
              <View style={styles.flex1}>
                <Text variant="cardTitle">{path.title}</Text>
                <Text variant="caption" tone="secondary" tabular>
                  {`${path.completedCourses}/${path.courseCount} kurs · %${path.percent}`}
                </Text>
                <Progress value={path.percent} testID={`learning-path-mine-progress-${path.id}`} />
              </View>
              <Button
                label="Devam"
                variant="secondary"
                size="sm"
                fullWidth={isCompactPhone}
                trailingIcon="chevron-forward"
                onPress={() => openPath(path)}
              />
            </View>
          </React.Fragment>
        ))}
      </Card>
    </View>
  ) : null;

  const publicPane = showPathsSkeleton ? (
    <View style={styles.section}>
      <Skeleton height={164} radius={RADIUS.card} />
      <Skeleton height={164} radius={RADIUS.card} />
    </View>
  ) : pathsQuery.error ? (
    <ErrorState message={pathsQuery.error.safeMessage} onRetry={() => void pathsQuery.refetch()} />
  ) : paths.length > 0 ? (
    <View style={styles.section}>
      {pathColumns > 1
        ? pathGroups.map((group) => (
            <View key={group[0]!.id} style={styles.gridRow}>
              {group.map((path) => (
                <View key={path.id} style={styles.gridCell}>{renderPathCard(path)}</View>
              ))}
            </View>
          ))
        : paths.map(renderPathCard)}
    </View>
  ) : (
    <EmptyState
      title="Yayınlanmış öğrenme yolu yok"
      description="Yayınlanmış kurslardan oluşturulan yollar burada görünür."
      icon="map-outline"
    />
  );

  if (useSplit) {
    return (
      <Screen scroll={false} safeBottomInset={safeBottomInset} testID="learning-paths-screen">
        {header}
        <AdaptiveSplitView
          master={
            <ScrollView contentContainerStyle={styles.splitMasterContent}>
              {enrolledPane}
            </ScrollView>
          }
          detail={
            <ScrollView contentContainerStyle={styles.splitDetailContent}>
              {publicPane}
            </ScrollView>
          }
          minBreakpoint="expanded"
          masterWidth={320}
          testID="learning-paths-split"
        />
      </Screen>
    );
  }

  return (
    <Screen scroll safeBottomInset={safeBottomInset} testID="learning-paths-screen">
      {header}

      {!hasEnrolled ? mineError : null}
      {hasEnrolled ? (
        <View style={styles.section}>
          <Text variant="sectionTitle">Yollarım</Text>
          {mineError}
          <Card elevated style={styles.mineCard}>
            {mineQuery.data!.map((path, index) => (
              <React.Fragment key={path.id}>
                {index > 0 ? <Divider /> : null}
                <View style={[styles.mineRow, isCompactPhone && styles.mineRowCompact]}>
                  <View style={styles.flex1}>
                    <Text variant="cardTitle">{path.title}</Text>
                    <Text variant="caption" tone="secondary" tabular>
                      {`${path.completedCourses}/${path.courseCount} kurs · %${path.percent}`}
                    </Text>
                    <Progress value={path.percent} testID={`learning-path-mine-progress-${path.id}`} />
                  </View>
                  <Button
                    label="Devam"
                    variant="secondary"
                    size="sm"
                    fullWidth={isCompactPhone}
                    trailingIcon="chevron-forward"
                    onPress={() => openPath(path)}
                  />
                </View>
              </React.Fragment>
            ))}
          </Card>
        </View>
      ) : null}

      {publicPane}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.md },
  mineCard: { gap: SPACING.md },
  card: { flex: 1, gap: SPACING.md, justifyContent: 'space-between' },
  cardBody: { gap: SPACING.xs, flex: 1 },
  cardFooter: { marginTop: SPACING.xs },
  gridRow: { flexDirection: 'row', gap: SPACING.md, alignItems: 'stretch' },
  gridCell: { flex: 1, minWidth: 0 },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  mineRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  mineRowCompact: { flexDirection: 'column', alignItems: 'stretch', gap: SPACING.sm },
  flex1: { flex: 1, minWidth: 0, gap: SPACING.xs },
  splitMaster: { gap: SPACING.md },
  splitMasterContent: { padding: SPACING.md, gap: SPACING.md },
  splitDetailContent: { padding: SPACING.md },
});
