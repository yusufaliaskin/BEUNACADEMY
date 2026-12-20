import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { getLanguage, localeTag } from '@/localization/languageStore';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { CourseId } from '@/contracts/models';
import type { CourseCompletionDto } from '@/features/learning/domain/studentExtrasTypes';
import { useMotionConfig } from '@/design-system/motion';
import { Badge, Button, Card, EmptyState, ErrorState, Header, Icon, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { MOTION_DURATION, RADIUS, SPACING } from '@/design-system/tokens';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useTheme } from '@/providers/ThemeProvider';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

interface CourseCompletionSource {
  getCourseCompletion(courseId: CourseId): Promise<{ readonly ok: boolean; readonly data?: CourseCompletionDto; readonly error?: unknown }>;
}

/**
 * Honest completion surface: shows the real requirement checklist and only celebrates
 * when the enrollment is actually completed. No XP, badges or streaks.
 */
export function CourseCompletionScreen({ courseId, completionRepo }: { courseId: CourseId; completionRepo?: CourseCompletionSource | null }) {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const { colors } = useTheme();
  const services = useOptionalAppServices();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const repo = completionRepo ?? (services?.assessmentExtras && canAccessPersonalData && accountId
    ? {
      getCourseCompletion: async (targetCourseId: string) => {
        const res = await services.assessmentExtras!.completionSummary(targetCourseId as never);
        return res;
      },
    } : null);
  const { reduceMotion } = useMotionConfig();

  const completionQuery = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'course-completion', courseId],
    enabled: canAccessPersonalData && Boolean(accountId && repo && courseId),
    queryFn: async () => {
      const result = await repo!.getCourseCompletion!(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const showCompletionSkeleton = useDelayedLoading(completionQuery.isLoading);

  const summary: CourseCompletionDto | null = completionQuery.data ?? null;
  const remaining = useMemo(
    () => summary?.requirements.filter((requirement) => !requirement.done) ?? [],
    [summary],
  );

  if (!accountId) {
    return (
      <Screen maxWidth="reading" testID="course-completion-screen">
        <Header title="Kurs Tamamlanması" centerTitle showBack onBack={() => safeBack(router, '/(tabs)/my-learning')} />
        <ErrorState message="Kurs tamamlanmasını görmek için oturum açmanız gerekli." />
      </Screen>
    );
  }
  if (!repo?.getCourseCompletion) {
    return (
      <Screen maxWidth="reading" testID="course-completion-screen">
        <Header title="Kurs Tamamlanması" centerTitle showBack onBack={() => safeBack(router, '/(tabs)/my-learning')} />
        <ErrorState message="Bu ortamda kurs tamamlanma özeti kullanılamıyor." />
      </Screen>
    );
  }
  if (showCompletionSkeleton) {
    return (
      <Screen maxWidth="reading" testID="course-completion-screen">
        <Header title="Kurs Tamamlanması" centerTitle showBack onBack={() => safeBack(router, '/(tabs)/my-learning')} />
        <Skeleton height={180} radius={RADIUS.card} />
        <Skeleton height={120} radius={RADIUS.card} />
      </Screen>
    );
  }
  if (!summary) {
    const errorCode = (completionQuery.error as { code?: string } | null)?.code;
    if (errorCode === 'NOT_FOUND') {
      return (
        <Screen maxWidth="reading" testID="course-completion-screen">
          <Header title="Kurs Tamamlanması" centerTitle showBack onBack={() => safeBack(router, '/(tabs)/my-learning')} />
          <EmptyState
            title="Kurs bulunamadı"
            description="Bu kurs yayından kaldırılmış veya erişiminiz sona ermiş olabilir."
            icon="trophy-outline"
            actionLabel="Kursları Keşfet"
            onAction={() => router.push('/(tabs)/explore')}
            testID="course-completion-not-found"
          />
        </Screen>
      );
    }
    return (
      <Screen maxWidth="reading" testID="course-completion-screen">
        <Header title="Kurs Tamamlanması" centerTitle showBack onBack={() => safeBack(router, '/(tabs)/my-learning')} />
        <ErrorState
          message={(completionQuery.error as { safeMessage?: string } | null)?.safeMessage ?? 'Kurs tamamlanma özeti okunamadı.'}
          onRetry={() => void completionQuery.refetch()}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} testID="course-completion-screen">
      <Header title={summary.completed ? 'Kurs Tamamlandı' : 'Kurs Tamamlanması'} centerTitle showBack onBack={() => safeBack(router, '/(tabs)/my-learning')} />

      <Animated.View
        entering={reduceMotion ? undefined : FadeInDown.duration(MOTION_DURATION.success.default)}
      >
        <Card elevated testID="course-completion-hero" style={styles.heroCard}>
        <View style={styles.heroTop}>
          <View style={[styles.heroIcon, { backgroundColor: summary.completed ? colors.successSubtle : colors.accent.subtle }]}>
            <Icon name={summary.completed ? 'trophy-outline' : 'flag-outline'} size={28} tone={summary.completed ? 'success' : 'accent'} />
          </View>
          <Badge
            label={summary.completed ? 'Tamamlandı' : 'Devam ediyor'}
            tone={summary.completed ? 'success' : 'warning'}
            icon={summary.completed ? 'checkmark-circle' : 'time-outline'}
          />
        </View>
        <Text variant="pageTitle">{summary.courseTitle}</Text>
        <Text variant="body" tone="secondary">
          {summary.completed
            ? 'Bu kursun tüm zorunlu gereksinimlerini tamamladınız. Öğrenme özetiniz aşağıda.'
            : `Kursu tamamlamak için ${remaining.length} gereksinim kaldı. Aşağıdaki kontrol listesini inceleyin.`}
        </Text>
        <Progress value={summary.percent} showPercent label="Ders tamamlama" />
        {summary.completed && summary.completedAt ? (
          <Text variant="caption" tone="secondary">
            Tamamlanma: {new Date(summary.completedAt).toLocaleDateString(localeTag(getLanguage()))}
          </Text>
        ) : null}
      </Card>
      </Animated.View>

      <View style={styles.statRow}>
        <Card style={styles.statCard}>
          <Text variant="caption" tone="secondary">Dersler</Text>
          <Text variant="cardTitle" tabular>{summary.lessonsCompleted}/{summary.lessonsTotal}</Text>
        </Card>
        <Card style={styles.statCard}>
          <Text variant="caption" tone="secondary">Sınavlar</Text>
          <Text variant="cardTitle" tabular>{summary.quizzesPassed}/{summary.quizzesTotal}</Text>
        </Card>
        {summary.projectsTotal > 0 ? (
          <Card style={styles.statCard}>
            <Text variant="caption" tone="secondary">Projeler</Text>
            <Text variant="cardTitle" tabular>{summary.projectsCompleted}/{summary.projectsTotal}</Text>
          </Card>
        ) : null}
        <Card style={styles.statCard}>
          <Text variant="caption" tone="secondary">Final</Text>
          <Text variant="cardTitle">{!summary.finalRequired ? 'Gerekmiyor' : summary.final ? (summary.final.passed ? 'Geçti' : 'Bekliyor') : 'Yok'}</Text>
        </Card>
      </View>

      <Text variant="sectionTitle">Gereksinimler</Text>
      {summary.requirements.map((requirement) => (
        <Card key={requirement.key} testID={`completion-requirement-${requirement.key}`}>
          <View style={styles.requirementRow}>
            <Icon
              name={requirement.done ? 'checkmark-circle' : 'ellipse-outline'}
              size={20}
              tone={requirement.done ? 'success' : 'muted'}
            />
            <View style={styles.flex1}>
              <Text variant="body">{requirement.label}</Text>
              {requirement.detail ? <Text variant="bodySmall" tone="secondary">{requirement.detail}</Text> : null}
            </View>
            <Badge label={requirement.done ? 'Tamam' : 'Bekliyor'} tone={requirement.done ? 'success' : 'warning'} />
          </View>
        </Card>
      ))}

      {summary.final && summary.finalRequired ? (
        <Button
          label={summary.final.passed ? 'Final Sonucunu Gör' : 'Finale Git'}
          variant="secondary"
          size="md"
          onPress={() => router.push(`/final/${courseId}` as never)}
          testID="completion-open-final"
        />
      ) : null}

      {summary.nextCourse && summary.completed ? (
        <Card style={styles.nextCard} testID="completion-next-course">
          <View style={styles.requirementRow}>
            <Icon name="arrow-forward-circle-outline" size={22} tone="accent" />
            <View style={styles.flex1}>
              <Text variant="caption" tone="secondary">Sonraki eğitim önerisi</Text>
              <Text variant="cardTitle">{summary.nextCourse.title}</Text>
            </View>
            <Button
              label="Kursa Git"
              variant="secondary"
              size="md"
              onPress={() => router.push(`/course/${summary.nextCourse!.id}`)}
              testID="completion-next-course-btn"
            />
          </View>
        </Card>
      ) : null}

      <Button label="Kursa Dön" variant="secondary" size="md" onPress={() => safeBack(router, '/(tabs)/my-learning')} testID="completion-back" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroCard: { gap: SPACING.md },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroIcon: { width: 52, height: 52, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  statCard: { flexGrow: 1, flexBasis: '46%', minWidth: 0, gap: SPACING.xs },
  requirementRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  nextCard: { gap: SPACING.sm },
  flex1: { flex: 1, minWidth: 0 },
});
