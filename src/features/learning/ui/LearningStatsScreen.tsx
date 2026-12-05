import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { localeTag, useLanguage } from '@/localization/languageStore';
import { SPACING } from '@/design-system/tokens';
import { Card, ErrorState, Header, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { getLearningStats, type LearningStats } from '../data/learningInsightsRepository';
import { getStudyMinutesByDay, getStudyProgress, type StudyProgress } from '../data/studySessionRepository';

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
  const { colors } = useTheme();
  const language = useLanguage();
  const userId = session?.user.id ?? null;
  const [stats, setStats] = useState<LearningStats | null>(null);
  const [study, setStudy] = useState<StudyProgress | null>(null);
  const [minutesByDay, setMinutesByDay] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    Promise.all([
      getLearningStats(userId),
      getStudyProgress(userId).catch(() => null),
      getStudyMinutesByDay(userId).catch(() => ({})),
    ])
      .then(([value, studyValue, daily]) => {
        if (!active) return;
        setStats(value);
        setStudy(studyValue);
        setMinutesByDay(daily as Record<string, number>);
      })
      .catch(() => { if (active) setError('İstatistikler yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId]);

  return (
    <Screen scroll contentStyle={styles.container} testID="learning-stats-screen">
      <Header title="Öğrenim İstatistikleri" showBack onBack={() => router.back()} />
      {!userId ? <ErrorState message="İstatistikler için oturum açın." /> : loading ? (
        <>
          <Card style={styles.card}>
            <Skeleton height={22} width="40%" />
            <View style={styles.grid}>
              <Skeleton height={72} width="45%" />
              <Skeleton height={72} width="45%" />
              <Skeleton height={72} width="45%" />
              <Skeleton height={72} width="45%" />
            </View>
          </Card>
          <Card style={styles.card}>
            <Skeleton height={22} width="45%" />
            <Skeleton height={10} radius={5} />
            <Skeleton height={10} radius={5} />
            <Skeleton height={150} />
          </Card>
        </>
      ) : error || !stats ? <ErrorState message={error ?? 'İstatistikler yüklenemedi.'} /> : (
        <>
          <Card style={styles.card}>
            <Text variant="cardTitle">Kurslar</Text>
            <View style={styles.grid}>
              <StatCell label="Kayıtlı kurs" value={stats.enrolledCourses} />
              <StatCell label="Devam eden" value={stats.activeCourses} />
              <StatCell label="Tamamlanan" value={stats.completedCourses} />
              <StatCell label="Ortalama ilerleme" value={`${stats.averagePercent}%`} />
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
            <Progress
              value={study && study.dailyGoalMinutes > 0 ? Math.min(100, Math.round((study.todayMinutes / study.dailyGoalMinutes) * 100)) : 0}
              label={`Günlük hedef · ${study?.todayMinutes ?? 0}/${study?.dailyGoalMinutes ?? 0} dk`}
              showPercent
            />
            <Text variant="caption" tone={study?.dailyGoalMet ? 'success' : 'secondary'}>
              {study?.dailyGoalMet ? 'Günlük hedef tamamlandı' : 'Günlük hedef henüz tamamlanmadı'}
            </Text>
            {study && study.weeklyGoalMinutes > 0 ? (
              <>
                <Progress
                  value={Math.min(100, Math.round((study.weekMinutes / study.weeklyGoalMinutes) * 100))}
                  label={`Haftalık hedef · ${study.weekMinutes}/${study.weeklyGoalMinutes} dk`}
                  showPercent
                />
                <Text variant="caption" tone={study.weeklyGoalMet ? 'success' : 'secondary'}>
                  {study.weeklyGoalMet ? 'Haftalık hedef tamamlandı' : 'Haftalık hedef henüz tamamlanmadı'}
                </Text>
              </>
            ) : null}
          </Card>
          <Card style={styles.card} testID="stats-weekly-chart">
            <Text variant="cardTitle">Bu hafta gerçek çalışma</Text>
            {(() => {
              const days = Array.from({ length: 7 }, (_, offset) => {
                const date = new Date();
                date.setDate(date.getDate() - (6 - offset));
                const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
                return {
                  key,
                  label: date.toLocaleDateString(localeTag(language), { weekday: 'short' }),
                  minutes: minutesByDay[key] ?? 0,
                };
              });
              const max = Math.max(1, ...days.map((day) => day.minutes));
              return days.some((day) => day.minutes > 0) ? (
                <View style={styles.chart} accessibilityLabel="Son yedi gün çalışma dakikaları">
                  {days.map((day) => (
                    <View key={day.key} style={styles.chartColumn}>
                      <Text variant="caption" tone="secondary">{day.minutes}</Text>
                      <View style={[styles.chartTrack, { height: 72 }]}>
                        <View style={[styles.chartBar, { height: Math.max(3, Math.round((day.minutes / max) * 72)), backgroundColor: colors.accent.primary }]} />
                      </View>
                      <Text variant="caption" tone="muted">{day.label}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text variant="body" tone="secondary">Bu hafta için gerçek çalışma kaydı yok. Ders okuyucuda geçirilen süre burada görünecek.</Text>
              );
            })()}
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
  chart: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: SPACING.xs },
  chartColumn: { flex: 1, alignItems: 'center', gap: 2 },
  chartTrack: { width: '70%', justifyContent: 'flex-end', backgroundColor: 'transparent' },
  chartBar: { width: '100%', borderRadius: 4 },
});
