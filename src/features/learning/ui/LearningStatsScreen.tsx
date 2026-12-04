import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import { Card, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { getLearningStats, type LearningStats } from '../data/learningInsightsRepository';
import { getStudyProgress, type StudyProgress } from '../data/studySessionRepository';

function StatCell({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.cell}>
      <Text variant="pageTitle" style={styles.value}>{value}</Text>
      <Text variant="caption" tone="secondary" align="center">{label}</Text>
    </View>
  );
}

export function LearningStatsScreen() {
  const router = useRouter();
  const { session } = useAuthGate();
  const userId = session?.user.id ?? null;
  const [stats, setStats] = useState<LearningStats | null>(null);
  const [study, setStudy] = useState<StudyProgress | null>(null);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    Promise.all([
      getLearningStats(userId),
      getStudyProgress(userId).catch(() => null),
    ])
      .then(([value, studyValue]) => {
        if (!active) return;
        setStats(value);
        setStudy(studyValue);
      })
      .catch(() => { if (active) setError('İstatistikler yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId]);

  return (
    <Screen scroll contentStyle={styles.container} testID="learning-stats-screen">
      <Header title="Öğrenim İstatistikleri" showBack onBack={() => router.back()} />
      {!userId ? <ErrorState message="İstatistikler için oturum açın." /> : loading ? (
        <Card style={styles.card}><Skeleton height={120} /></Card>
      ) : error || !stats ? <ErrorState message={error ?? 'İstatistikler yüklenemedi.'} /> : (
        <>
          <Card style={styles.card}>
            <Text variant="cardTitle">Kurslar</Text>
            <View style={styles.grid}>
              <StatCell label="Kayıtlı kurs" value={stats.enrolledCourses} />
              <StatCell label="Devam eden" value={stats.activeCourses} />
              <StatCell label="Tamamlanan" value={stats.completedCourses} />
              <StatCell label="Ortalama %" value={`${stats.averagePercent}%`} />
            </View>
          </Card>
          <Card style={styles.card}>
            <Text variant="cardTitle">Çalışma süresi</Text>
            <View style={styles.grid}>
              <StatCell label="Bugün" value={`${study?.todayMinutes ?? 0} / ${study?.dailyGoalMinutes ?? 15} dk`} />
              <StatCell
                label="Bu hafta"
                value={study && study.weeklyGoalMinutes > 0
                  ? `${study.weekMinutes} / ${study.weeklyGoalMinutes} dk`
                  : `${study?.weekMinutes ?? 0} dk`}
              />
            </View>
            <Text variant="caption" tone={study?.dailyGoalMet ? 'success' : 'secondary'}>
              {study?.dailyGoalMet ? 'Günlük hedef tamamlandı' : 'Günlük hedef henüz tamamlanmadı'}
            </Text>
            {study && study.weeklyGoalMinutes > 0 ? (
              <Text variant="caption" tone={study.weeklyGoalMet ? 'success' : 'secondary'}>
                {study.weeklyGoalMet ? 'Haftalık hedef tamamlandı' : 'Haftalık hedef henüz tamamlanmadı'}
              </Text>
            ) : null}
          </Card>
          <Card style={styles.card}>
            <Text variant="cardTitle">Dersler ve Sınavlar</Text>
            <View style={styles.grid}>
              <StatCell label="Tamamlanan ders" value={stats.completedLessons} />
              <StatCell label="Devam eden ders" value={stats.inProgressLessons} />
              <StatCell label="Quiz denemesi" value={stats.quizAttempts} />
              <StatCell label="Final denemesi" value={stats.finalAttempts} />
            </View>
          </Card>
          <Text variant="caption" tone="muted">
            Bu değerler yalnız gerçek Supabase kayıtlarından hesaplanır. Aktif çalışma süresi ders
            odakta ve uygulama ön plandayken ölçülür; arka planda süre biriktirilmez.
          </Text>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: SPACING.lg },
  cell: { width: '50%', alignItems: 'center', gap: 2 },
  value: { fontSize: 28 },
});
