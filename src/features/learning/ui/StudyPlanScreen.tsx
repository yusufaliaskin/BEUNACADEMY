import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useLanguage } from '@/localization/languageStore';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { SPACING } from '@/design-system/tokens';
import { Card, Chip, Divider, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { getStudyPlan, setStudyPlanDay, type StudyPlanDay } from '../data/studyPlanRepository';

/** ISO weekday ids (1 = Monday … 7 = Sunday) with explicit locale labels. */
const DAYS = [
  { id: 1, tr: { short: 'Pzt.', full: 'Pazartesi' }, en: { short: 'Mon', full: 'Monday' } },
  { id: 2, tr: { short: 'Sal.', full: 'Salı' }, en: { short: 'Tue', full: 'Tuesday' } },
  { id: 3, tr: { short: 'Çar.', full: 'Çarşamba' }, en: { short: 'Wed', full: 'Wednesday' } },
  { id: 4, tr: { short: 'Per.', full: 'Perşembe' }, en: { short: 'Thu', full: 'Thursday' } },
  { id: 5, tr: { short: 'Cum.', full: 'Cuma' }, en: { short: 'Fri', full: 'Friday' } },
  { id: 6, tr: { short: 'Cmt.', full: 'Cumartesi' }, en: { short: 'Sat', full: 'Saturday' } },
  { id: 7, tr: { short: 'Paz.', full: 'Pazar' }, en: { short: 'Sun', full: 'Sunday' } },
] as const;
const OPTIONS = [0, 15, 30, 45, 60, 90].map((value) => ({ value: String(value), label: value === 0 ? 'Kapalı' : `${value} dk` }));

export function StudyPlanScreen() {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const language = useLanguage();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const userId = canAccessPersonalData ? accountId : null;
  const [plan, setPlan] = useState<StudyPlanDay[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const showLoading = useDelayedLoading(loading);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getStudyPlan(userId)
      .then((items) => {
        if (active) setPlan(items);
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, reloadKey]);

  const minutesFor = (day: number) => plan.find((item) => item.dayOfWeek === day)?.targetMinutes ?? 0;

  const updateDay = (day: number, minutes: number) => {
    if (!userId) return;
    setPlan((current) => {
      const next = current.filter((item) => item.dayOfWeek !== day);
      return [...next, { dayOfWeek: day, targetMinutes: minutes }].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
    });
    void setStudyPlanDay(userId, day, minutes).catch(() => setError('Plan kaydedilemedi.'));
  };

  const handleRetry = () => {
    setLoading(true);
    setLoadError(false);
    setError(null);
    setReloadKey((k) => k + 1);
  };

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} contentStyle={styles.container} testID="study-plan-screen">
      <Header title="Çalışma Planı" centerTitle showBack onBack={() => safeBack(router, '/settings')} />
      {!userId ? <ErrorState message="Plan için oturum açın." /> : loadError ? (
        <ErrorState message="Çalışma planı yüklenemedi." onRetry={handleRetry} />
      ) : showLoading ? (
        <Card style={styles.card}><Skeleton height={180} /></Card>
      ) : (
        <Card style={styles.card}>
          <Text variant="caption" tone="secondary">
            Haftalık hedeflerinizi gün bazında belirleyin. Bu değerler plan hedefleridir; gerçek çalışma süresi ölçümü değildir.
          </Text>
          <View style={styles.dayChips}>
            {DAYS.map((day) => {
              const minutes = minutesFor(day.id);
              return (
                <Chip
                  key={day.id}
                  label={`${day[language].short} · ${minutes === 0 ? 'Kapalı' : `${minutes} dk`}`}
                  selected={selectedDay === day.id}
                  onPress={() => setSelectedDay(day.id)}
                  testID={`study-plan-day-${day.id}`}
                />
              );
            })}
          </View>
          <Divider />
          <Text variant="cardTitle">{DAYS.find((day) => day.id === selectedDay)?.[language].full}</Text>
          <View style={styles.valueChips}>
            {OPTIONS.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                selected={String(minutesFor(selectedDay)) === option.value}
                onPress={() => updateDay(selectedDay, Number(option.value))}
                testID={`study-plan-value-${option.value}`}
              />
            ))}
          </View>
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
  valueChips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
});
