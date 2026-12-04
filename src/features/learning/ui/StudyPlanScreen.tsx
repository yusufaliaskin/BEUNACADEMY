import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import { Card, ErrorState, Header, Screen, Segment, Skeleton, Text } from '@/design-system/primitives';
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
          {DAYS.map((label, index) => (
            <View key={label} style={styles.dayBlock}>
              <Text variant="label">{label}</Text>
              <Segment
                options={OPTIONS}
                value={String(minutesFor(index + 1))}
                onChange={(value) => updateDay(index + 1, Number(value))}
                testID={`study-plan-day-${index + 1}`}
              />
            </View>
          ))}
          {error ? <Text variant="caption" tone="danger">{error}</Text> : null}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  dayBlock: { gap: SPACING.xs },
});
