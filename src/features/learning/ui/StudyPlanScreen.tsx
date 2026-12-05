import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import { Card, Chip, ErrorState, Header, Screen, Segment, Skeleton, Text } from '@/design-system/primitives';
import { getStudyPlan, setStudyPlanDay, type StudyPlanDay } from '../data/studyPlanRepository';

const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const OPTIONS = [0, 15, 30, 45, 60, 90].map((value) => ({ value: String(value), label: value === 0 ? 'Kapalı' : `${value} dk` }));

export function StudyPlanScreen() {
  const router = useRouter();
  const { session } = useAuthGate();
  const userId = session?.user.id ?? null;
  const [plan, setPlan] = useState<StudyPlanDay[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState(1);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getStudyPlan(userId)
      .then((items) => { if (active) setPlan(items); })
      .catch(() => { if (active) setError('Çalışma planı yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId]);

  const minutesFor = (day: number) => plan.find((item) => item.dayOfWeek === day)?.targetMinutes ?? 0;

  const updateDay = (day: number, minutes: number) => {
    if (!userId) return;
    setPlan((current) => {
      const next = current.filter((item) => item.dayOfWeek !== day);
      return [...next, { dayOfWeek: day, targetMinutes: minutes }].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
    });
    void setStudyPlanDay(userId, day, minutes).catch(() => setError('Plan kaydedilemedi.'));
  };

  return (
    <Screen scroll contentStyle={styles.container} testID="study-plan-screen">
      <Header title="Çalışma Planı" showBack onBack={() => router.back()} />
      {!userId ? <ErrorState message="Plan için oturum açın." /> : loading ? (
        <Card style={styles.card}><Skeleton height={180} /></Card>
      ) : (
        <Card style={styles.card}>
          <Text variant="caption" tone="secondary">
            Haftalık hedeflerinizi gün bazında belirleyin. Bu değerler plan hedefleridir; gerçek çalışma süresi ölçümü değildir.
          </Text>
          <View style={styles.dayChips}>
            {DAYS.map((label, index) => {
              const day = index + 1;
              const minutes = minutesFor(day);
              return (
                <Chip
                  key={label}
                  label={`${label.slice(0, 3)} · ${minutes === 0 ? 'Kapalı' : `${minutes} dk`}`}
                  selected={selectedDay === day}
                  onPress={() => setSelectedDay(day)}
                  testID={`study-plan-day-${day}`}
                />
              );
            })}
          </View>
          <Text variant="cardTitle">{DAYS[selectedDay - 1]}</Text>
          <Segment
            options={OPTIONS}
            value={String(minutesFor(selectedDay))}
            onChange={(value) => updateDay(selectedDay, Number(value))}
            testID="study-plan-day-value"
          />
          {error ? <Text variant="caption" tone="danger">{error}</Text> : null}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  dayChips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
});
