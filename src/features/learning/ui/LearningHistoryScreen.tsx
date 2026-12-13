import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Badge, Button, Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { getLearningHistory, type HistoryItem } from '../data/learningInsightsRepository';

const STATUS_LABELS: Record<string, string> = { completed: 'Tamamlandı', in_progress: 'Devam ediyor', not_started: 'Başlanmadı' };

export function LearningHistoryScreen() {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const userId = canAccessPersonalData ? accountId : null;
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const showLoading = useDelayedLoading(loading);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getLearningHistory(userId)
      .then((history) => { if (active) setItems(history); })
      .catch(() => { if (active) setError('Öğrenim geçmişi yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, reloadKey]);

  const handleRetry = () => {
    setLoading(true);
    setError(null);
    setReloadKey((k) => k + 1);
  };

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} contentStyle={styles.container} testID="learning-history-screen">
      <Header title="Öğrenim Geçmişi" centerTitle showBack onBack={() => safeBack(router, '/settings')} />
      {!userId ? <ErrorState message="Geçmişi görmek için oturum açın." /> : showLoading ? (
        <View style={styles.list}>
          <Skeleton height={88} radius={RADIUS.card} />
          <Skeleton height={88} radius={RADIUS.card} />
        </View>
      ) : error ? <ErrorState message={error} onRetry={handleRetry} /> : items.length === 0 ? (
        <EmptyState title="Henüz geçmiş yok" description="Bir derse başladığınızda etkinlikler burada listelenir." icon="time-outline" />
      ) : items.map((item) => (
        <Card key={`${item.lessonId}-${item.updatedAt}`} style={styles.card}>
          <View style={styles.row}>
            <Text variant="cardTitle" style={styles.flex1} numberOfLines={2}>{item.lessonTitle}</Text>
            <Badge label={STATUS_LABELS[item.status] ?? item.status} tone={item.status === 'completed' ? 'success' : 'neutral'} />
          </View>
          <Text variant="caption" tone="secondary" tabular>{item.courseTitle} · {item.updatedAt.slice(0, 16).replace('T', ' ')}</Text>
          <View style={styles.cardFooter}>
            <Button
              label="Derse Git"
              variant="secondary"
              size="sm"
              trailingIcon="chevron-forward"
              onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: item.lessonId, courseId: item.courseId } })}
            />
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.md },
  list: { gap: SPACING.md },
  card: { gap: SPACING.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  cardFooter: { alignItems: 'flex-start', marginTop: SPACING.xs },
  flex1: { flex: 1, minWidth: 0 },
});
