import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { Card, ErrorState, Header, IconButton, Screen, Skeleton, Text } from '@/design-system/primitives';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { useTheme } from '@/providers/ThemeProvider';
import { getLearningHistory, type HistoryItem } from '../data/learningInsightsRepository';
import { getStudyPlan, type StudyPlanDay } from '../data/studyPlanRepository';
import { getStudyMinutesByDay } from '../data/studySessionRepository';

const WEEKDAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

export function StudyCalendarScreen() {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const { colors } = useTheme();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const userId = canAccessPersonalData ? accountId : null;
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [plan, setPlan] = useState<StudyPlanDay[]>([]);
  const [minutesByDate, setMinutesByDate] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [monthOffset, setMonthOffset] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const showLoading = useDelayedLoading(loading);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    Promise.all([getLearningHistory(userId), getStudyPlan(userId), getStudyMinutesByDay(userId)])
      .then(([items, planItems, minutes]) => {
        if (!active) return;
        setHistory(items);
        setPlan(planItems);
        setMinutesByDate(minutes);
      })
      .catch(() => { if (active) setError('Takvim verileri yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, reloadKey]);

  const handleRetry = () => {
    setLoading(true);
    setError(null);
    setReloadKey((k) => k + 1);
  };

  const now = new Date();
  const monthDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const monthKey = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;

  const completedByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of history) {
      if (item.status !== 'completed') continue;
      const key = item.updatedAt.slice(0, 10);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [history]);

  const planByWeekday = new Map(plan.map((item) => [item.dayOfWeek, item.targetMinutes]));

  const firstWeekday = ((monthDate.getDay() + 6) % 7) + 1;
  const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
  const cells: { day: number | null; weekday: number }[] = [];
  for (let i = 1; i < firstWeekday; i += 1) cells.push({ day: null, weekday: i });
  for (let day = 1; day <= daysInMonth; day += 1) {
    const weekday = ((new Date(monthDate.getFullYear(), monthDate.getMonth(), day).getDay() + 6) % 7) + 1;
    cells.push({ day, weekday });
  }

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} contentStyle={styles.container} testID="study-calendar-screen">
      <Header title="Öğrenim Takvimi" centerTitle showBack onBack={() => safeBack(router, '/settings')} />
      {!userId ? <ErrorState message="Takvim için oturum açın." /> : showLoading ? (
        <Card style={styles.card}><Skeleton height={280} /></Card>
      ) : error ? <ErrorState message={error} onRetry={handleRetry} /> : (
        <>
          <Card style={styles.card}>
            <View style={styles.monthRow}>
              <IconButton
                name="chevron-back"
                variant="surface"
                onPress={() => setMonthOffset((value) => value - 1)}
                accessibilityLabel="Önceki ay"
              />
              <Text variant="sectionTitle">{MONTHS[monthDate.getMonth()]} {monthDate.getFullYear()}</Text>
              <IconButton
                name="chevron-forward"
                variant="surface"
                onPress={() => setMonthOffset((value) => value + 1)}
                accessibilityLabel="Sonraki ay"
              />
            </View>
            <View style={styles.weekRow}>
              {WEEKDAYS.map((label) => (
                <Text key={label} variant="caption" tone="muted" align="center" style={styles.cell}>{label}</Text>
              ))}
            </View>
            <View style={styles.grid}>
              {cells.map((cell, index) => {
                if (!cell.day) return <View key={`empty-${index}`} style={styles.cell} />;
                const dateKey = `${monthKey}-${String(cell.day).padStart(2, '0')}`;
                const planned = planByWeekday.get(cell.weekday) ?? 0;
                const completed = completedByDate.get(dateKey) ?? 0;
                const studied = minutesByDate[dateKey] ?? 0;
                return (
                  <View
                    key={dateKey}
                    style={[
                      styles.cell,
                      styles.dayCell,
                      { borderColor: colors.border.subtle },
                      completed > 0 ? { backgroundColor: colors.accent.subtle } : null,
                    ]}
                  >
                    <Text variant="caption" tabular>{cell.day}</Text>
                    {studied > 0 ? (
                      <Text variant="caption" tone="accent" style={styles.mini}>{`${studied} dk`}</Text>
                    ) : planned > 0 ? (
                      <Text variant="caption" tone="muted" style={styles.mini}>{`${planned} dk`}</Text>
                    ) : null}
                    {completed > 0 ? (
                      <Text variant="caption" tone="accent" style={styles.mini}>{`${completed} ders`}</Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
            <Text variant="caption" tone="muted">
              Gösterilen dakikalar gerçek çalışma oturumlarından; çalışma yoksa haftalık plandan alınır. Ders sayıları gerçek tamamlamalardan gelir.
            </Text>
          </Card>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  weekRow: { flexDirection: 'row', flexWrap: 'wrap' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', alignItems: 'center', paddingVertical: SPACING.xs },
  dayCell: {
    borderWidth: BORDER_WIDTH.hairline,
    borderRadius: RADIUS.sm,
    marginVertical: SPACING.xs / 2,
    paddingVertical: SPACING.xs,
    minHeight: 52,
    justifyContent: 'center',
  },
  mini: { fontSize: 10, lineHeight: 13 },
});
