import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import { Button, Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { listLessonBookmarks, type SavedLesson } from '@/features/learning/data/lessonBookmarksRepository';

export function SavedLessonsScreen() {
  const router = useRouter();
  const { session } = useAuthGate();
  const userId = session?.user.id ?? null;
  const [items, setItems] = useState<SavedLesson[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    listLessonBookmarks(userId)
      .then((saved) => { if (active) setItems(saved); })
      .catch(() => { if (active) setError('Kaydedilen dersler yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId]);

  return (
    <Screen scroll contentStyle={styles.container} testID="saved-lessons-screen">
      <Header title="Kaydedilen Dersler" showBack onBack={() => router.back()} />
      {!userId ? <ErrorState message="Kaydedilen dersler için oturum açın." /> : loading ? (
        <Card style={styles.card}><Skeleton height={72} /><Skeleton height={72} /></Card>
      ) : error ? <ErrorState message={error} /> : items.length === 0 ? (
        <EmptyState title="Kaydedilen ders yok" description="Ders okuyucudaki Kaydet düğmesiyle dersleri buraya ekleyin." />
      ) : items.map((item) => (
        <Card key={item.lessonId} style={styles.card}>
          <Text variant="label">{item.lessonTitle}</Text>
          <Text variant="caption" tone="secondary">{item.courseTitle}</Text>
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

const styles = StyleSheet.create({ container: { gap: SPACING.md }, card: { gap: SPACING.xs } });
