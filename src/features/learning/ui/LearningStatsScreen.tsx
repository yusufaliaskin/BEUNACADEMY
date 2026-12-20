import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { isAppError } from '@/contracts/errors';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useTheme } from '@/providers/ThemeProvider';
import { localeTag, useLanguage } from '@/localization/languageStore';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { Badge, Card, ErrorState, Header, Progress, Screen, Text } from '@/design-system/primitives';
import { StatisticsSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { getLearningStats, type LearningStats } from '../data/learningInsightsRepository';
import { getStudyMinutesByDay, getStudyProgress, type StudyProgress } from '../data/studySessionRepository';

function StatCell({ label, value }: { label: string; value: string | number }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.cell, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
      <Text variant="pageTitle" tabular>{value}</Text>
      <Text variant="caption" tone="secondary" align="center">{label}</Text>
    </View>
  );
}

export function LearningStatsScreen() {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const { colors } = useTheme();
  const language = useLanguage();
  const userId = canAccessPersonalData ? accountId : null;
  const [stats, setStats] = useState<LearningStats | null>(null);
  const [study, setStudy] = useState<StudyProgress | null>(null);
  const [minutesByDay, setMinutesByDay] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const showStatsSkeleton = useDelayedLoading(loading);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    Promise.all([
      getLearningStats(userId),
      getStudyProgress(userId).catch(() => null),
      getStudyMinutesByDay(userId).catch(() => null),
    ])
      .then(([value, studyValue, daily]) => {
        if (!active) return;
        setStats(value);
        setStudy(studyValue);
        setMinutesByDay(daily);
      })
      .catch((cause) => { if (active) setError(isAppError(cause) ? cause.safeMessage : 'İstatistikler yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, reloadKey]);

  const handleRetry = () => {
    setLoading(true);
    setError(null);
    setReloadKey((k) => k + 1);
  };

  const last7Days = useMemo(() => Array.from({ length: 7 }, (_, offset) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - offset));
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return {
      key,
      label: date.toLocaleDateString(localeTag(language), { weekday: 'short' }),
      minutes: minutesByDay?.[key] ?? 0,
    };
  }), [minutesByDay, language]);
  const last7Total = useMemo(() => last7Days.reduce((sum, day) => sum + day.minutes, 0), [last7Days]);
  const last7Max = useMemo(() => Math.max(1, ...last7Days.map((day) => day.minutes)), [last7Days]);

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} contentStyle={styles.container} testID="learning-stats-screen">
      <Header title="Öğrenim İstatistikleri" centerTitle showBack onBack={() => safeBack(router, '/settings')} />
      {!userId ? <ErrorState message="İstatistikler için oturum açın." /> : showStatsSkeleton ? (
        <StatisticsSkeleton />
      ) : error || !stats ? <ErrorState message={error ?? 'İstatistikler yüklenemedi.'} onRetry={handleRetry} /> : (
        <>
          <Card style={styles.card}>
            <Text variant="cardTitle">Kurslar</Text>
            <View style={styles.grid}>
              <StatCell label="Kayıtlı kurs" value={stats.enrolledCourses} />
              <StatCell label="Devam eden" value={stats.activeCourses} />
              <StatCell label="Tamamlanan" value={stats.completedCourses} />
              <StatCell label="Ortalama ilerleme" value={`%${stats.averagePercent}`} />
            </View>
          </Card>
          <Card style={styles.card}>
            <Text variant="cardTitle">Çalışma süresi</Text>
            {!study ? <Text variant="bodySmall" tone="secondary">Çalışma hedefi bilgisi şu anda alınamadı.</Text> : <>
            <View style={styles.grid}>
              <StatCell label="Bugün" value={`${study?.todayMinutes ?? 0} / ${study?.dailyGoalMinutes ?? 15} dk`} />
              <StatCell
                label="Bu hafta (Pzt–Paz)"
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
            </>}
          </Card>
          <Card style={styles.card} testID="stats-weekly-chart">
            <View style={styles.chartHeader}>
              <Text variant="cardTitle">Son 7 gün gerçek çalışma</Text>
              <Badge label={`${last7Total} dk`} tone={last7Total > 0 ? 'accent' : 'neutral'} />
            </View>
            {minutesByDay === null ? (
              <Text variant="bodySmall" tone="secondary">Günlük çalışma kayıtları şu anda alınamadı.</Text>
            ) : last7Total > 0 ? (
              <View style={styles.chart} accessibilityLabel="Son yedi gün çalışma dakikaları">
                {last7Days.map((day) => {
                  const hasMinutes = day.minutes > 0;
                  const barHeight = hasMinutes
                    ? Math.max(8, Math.round((day.minutes / last7Max) * 72))
                    : 3;
                  return (
                    <View key={day.key} style={styles.chartColumn}>
                      <Text variant="caption" tone={hasMinutes ? 'primary' : 'muted'} tabular>
                        {day.minutes}
                      </Text>
                      <View style={styles.chartTrack}>
                        <View
                          style={[
                            styles.chartBar,
                            {
                              height: barHeight,
                              backgroundColor: hasMinutes ? colors.accent.primary : colors.border.subtle,
                            },
                          ]}
                        />
                      </View>
                      <Text variant="caption" tone="muted">{day.label}</Text>
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text variant="bodySmall" tone="secondary">
                Son 7 gün için gerçek çalışma kaydı yok. Ders okuyucuda geçirilen süre burada görünecek.
              </Text>
            )}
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  cell: {
    flexGrow: 1,
    flexBasis: '46%',
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.hairline,
    gap: SPACING.xs,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  chart: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: SPACING.xs },
  chartColumn: { flex: 1, minWidth: 0, alignItems: 'center', gap: SPACING.xs },
  chartTrack: { width: '68%', height: 72, justifyContent: 'flex-end', backgroundColor: 'transparent' },
  chartBar: { width: '100%', borderRadius: RADIUS.xs },
});
