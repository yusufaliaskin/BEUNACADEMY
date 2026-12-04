import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import { Badge, Button, Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { getLearningHistory, type HistoryItem } from '../data/learningInsightsRepository';

const STATUS_LABELS: Record<string, string> = { completed: 'Tamamlandı', in_progress: 'Devam ediyor', not_started: 'Başlanmadı' };

export function LearningHistoryScreen() {
  const router = useRouter();
  const { session } = useAuthGate();
  const userId = session?.user.id ?? null;
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getLearningHistory(userId)
      .then((history) => { if (active) setItems(history); })
      .catch(() => { if (active) setError('Öğrenim geçmişi yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId]);

  return (
    <Screen scroll contentStyle={styles.container} testID="learning-history-screen">
      <Header title="Öğrenim Geçmişi" showBack onBack={() => router.back()} />
      {!userId ? <ErrorState message="Geçmişi görmek için oturum açın." /> : loading ? (
        <Card style={styles.card}><Skeleton height={72} /><Skeleton height={72} /></Card>
      ) : error ? <ErrorState message={error} /> : items.length === 0 ? (
        <EmptyState title="Henüz geçmiş yok" description="Bir derse başladığınızda etkinlikler burada listelenir." />
      ) : items.map((item) => (
        <Card key={`${item.lessonId}-${item.updatedAt}`} style={styles.card}>
          <View style={styles.row}>
            <Text variant="label" style={styles.flex1}>{item.lessonTitle}</Text>
            <Badge label={STATUS_LABELS[item.status] ?? item.status} tone={item.status === 'completed' ? 'success' : 'neutral'} />
          </View>
          <Text variant="caption" tone="secondary">{item.courseTitle} · {item.updatedAt.slice(0, 16).replace('T', ' ')}</Text>
          <Button
            label="Derse Git"
            variant="secondary"
            size="md"
            onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: item.lessonId, courseId: item.courseId } })}
          />
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.md },
  card: { gap: SPACING.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex1: { flex: 1 },
});
