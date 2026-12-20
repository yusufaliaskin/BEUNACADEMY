import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { AppError } from '@/contracts/errors';
import type { LearningPathDetail } from '@/features/learning/domain/studentExtrasTypes';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { Badge, Button, Card, Divider, EmptyState, ErrorState, Header, ListRow, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

export function LearningPathDetailScreen({ pathId }: { pathId: string }) {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const queryClient = useQueryClient();
  const services = useOptionalAppServices();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const repo = services?.learningPaths ?? null;
  const [gateVisible, setGateVisible] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [enrollError, setEnrollError] = useState<string | null>(null);

  const query = useQuery<LearningPathDetail, AppError>({
    queryKey: ['account', accountId ?? 'anonymous', 'learning-paths', 'detail', pathId],
    enabled: Boolean(repo && pathId),
    queryFn: async () => {
      const result = await repo!.get(pathId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const join = useMutation({
    mutationFn: async (id: string) => {
      const result = await repo!.enroll(id);
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: async () => {
      setEnrollError(null);
      setMessage('Öğrenme yoluna katıldınız.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['learning-paths'] }),
        queryClient.invalidateQueries({ queryKey: ['account', accountId ?? 'anonymous', 'learning-paths'] }),
        queryClient.invalidateQueries({ queryKey: ['account', canAccessPersonalData ? accountId : 'anonymous', 'local', 'enrollments'] }),
      ]);
    },
    onError: (error: AppError) => {
      setMessage(null);
      setEnrollError(error.safeMessage);
    },
  });

  const showPathSkeleton = useDelayedLoading(query.isLoading);

  const header = <Header title="Öğrenme Yolu" centerTitle showBack onBack={() => safeBack(router, '/learning-paths')} />;

  if (!repo) {
    return <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset}>{header}<EmptyState title="Öğrenme yolu kullanılamıyor" description="Bağlantı sağlandığında içerik burada gösterilir." icon="map-outline" /></Screen>;
  }
  if (showPathSkeleton) {
    return <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset}>{header}<Skeleton height={160} radius={RADIUS.card} /><Skeleton height={220} radius={RADIUS.card} /></Screen>;
  }
  if (query.error || !query.data) {
    return (
      <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset}>
        {header}
        <ErrorState message={query.error?.safeMessage ?? 'Öğrenme yolu açılamadı.'} onRetry={() => void query.refetch()} />
      </Screen>
    );
  }

  const path = query.data;
  const isEnrolled = path.enrollmentStatus !== null;
  const nextCourse = path.courses.find((course) => !course.completed) ?? null;

  const handlePrimary = () => {
    if (!canAccessPersonalData || !accountId) {
      setGateVisible(true);
      return;
    }
    if (!isEnrolled) {
      join.mutate(path.id);
      return;
    }
    if (nextCourse) router.push(`/course/${nextCourse.id}` as never);
  };

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} testID="learning-path-detail">
      {header}

      <Card elevated style={styles.hero}>
        <View style={styles.rowBetween}>
          <Badge label="Öğrenme yolu" tone="accent" icon="map-outline" />
          <Badge label={`${path.courseCount} kurs`} tone="neutral" />
        </View>
        <Text variant="pageTitle">{path.title}</Text>
        <Text variant="body" tone="secondary">{path.subtitle}</Text>
        <Text variant="body">{path.description}</Text>
        {path.purpose ? (
          <View style={styles.metaBlock}>
            <Text variant="label">Amaç</Text>
            <Text variant="bodySmall" tone="secondary">{path.purpose}</Text>
          </View>
        ) : null}
        {path.audience ? (
          <View style={styles.metaBlock}>
            <Text variant="label">Kimler için</Text>
            <Text variant="bodySmall" tone="secondary">{path.audience}</Text>
          </View>
        ) : null}
        {path.prerequisites.length > 0 ? (
          <View style={styles.metaBlock}>
            <Text variant="label">Ön koşullar</Text>
            {path.prerequisites.map((item) => (
              <Text key={item} variant="bodySmall" tone="secondary">• {item}</Text>
            ))}
          </View>
        ) : null}
        {path.skills.length > 0 ? (
          <View style={styles.metaBlock}>
            <Text variant="label">Kazanılacak beceriler</Text>
            {path.skills.map((item) => (
              <Text key={item} variant="bodySmall" tone="secondary">• {item}</Text>
            ))}
          </View>
        ) : null}
        {isEnrolled ? (
          <View style={styles.progressBlock}>
            <Progress value={path.percent} label="Yol ilerlemesi" showPercent testID="learning-path-progress" />
            <Text variant="caption" tone="secondary">
              {`${path.completedCourses}/${path.courseCount} kurs tamamlandı`}
            </Text>
            <Text variant="caption" tone="secondary">Yol yüzdesi, kurs ilerlemelerinin ortalamasıdır.</Text>
          </View>
        ) : null}
        {enrollError ? <Text variant="caption" tone="danger" accessibilityRole="alert">{enrollError}</Text> : null}
        {message ? <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">{message}</Text> : null}
        <Button
          label={
            !canAccessPersonalData || !accountId
              ? 'Katılmak için giriş yap'
              : isEnrolled
                ? nextCourse ? 'Kaldığın yerden devam et' : path.courseCount > 0 && path.completedCourses >= path.courseCount ? 'Tüm kurslar tamamlandı' : 'Erişilebilir kurs kalmadı'
                : 'Öğrenme yoluna katıl'
          }
          variant="primary"
          size="lg"
          fullWidth
          disabled={isEnrolled && !nextCourse}
          loading={join.isPending}
          onPress={handlePrimary}
          testID="learning-path-primary"
        />
      </Card>

      {path.nextSteps ? (
        <Card testID="learning-path-next-steps" style={styles.metaBlock}>
          <Text variant="cardTitle">Sonraki Adım</Text>
          <Text variant="bodySmall" tone="secondary">{path.nextSteps}</Text>
        </Card>
      ) : null}

      <Text variant="sectionTitle">Yol Haritası</Text>
      {path.courseCount > path.courses.length ? (
        <Text variant="caption" tone="warning" testID="learning-path-partial-notice">
          Bu öğrenme yolundaki bazı kurslar henüz erişilebilir değil; mevcut kurslara devam edebilirsiniz.
        </Text>
      ) : null}
      <View style={styles.roadmapList}>
        {path.courses.map((course, index) => (
          <React.Fragment key={course.id}>
            {index > 0 ? <Divider /> : null}
            <ListRow
              leading={<Text variant="cardTitle" tone="muted" tabular>{String(index + 1).padStart(2, '0')}</Text>}
              title={course.title}
              subtitle={isEnrolled
                ? `${course.category.name} · ${course.completedLessons}/${course.totalLessons} ders · %${course.percent}`
                : course.category.name}
              trailing={isEnrolled ? <Badge label={course.completed ? 'Tamamlandı' : 'Devam'} tone={course.completed ? 'success' : 'warning'} /> : undefined}
              onPress={() => router.push(`/course/${course.id}` as never)}
              testID={`learning-path-course-${course.id}`}
            />
          </React.Fragment>
        ))}
      </View>

      <GuestAuthSheet
        visible={gateVisible}
        onClose={() => setGateVisible(false)}
        title="Öğrenme yoluna katılmak için giriş yapın"
        message="Yol ilerlemeniz ve kurs kayıtlarınız hesabınıza bağlıdır."
        pendingPath={`/learning-paths/${path.slug}`}
        testID="learning-path-auth-sheet"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: SPACING.md },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  progressBlock: { gap: SPACING.xs },
  metaBlock: { gap: SPACING.xs },
  roadmapList: { gap: SPACING.sm },
});
