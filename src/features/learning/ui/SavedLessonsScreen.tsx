import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Button, Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { listLessonBookmarks, type SavedLesson } from '@/features/learning/data/lessonBookmarksRepository';

export function SavedLessonsScreen() {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const userId = canAccessPersonalData ? accountId : null;
  const [items, setItems] = useState<SavedLesson[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const showLoading = useDelayedLoading(loading);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    listLessonBookmarks(userId)
      .then((saved) => { if (active) setItems(saved); })
      .catch(() => { if (active) setError('Kaydedilen dersler yüklenemedi.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, reloadKey]);

  const handleRetry = () => {
    setLoading(true);
    setError(null);
    setReloadKey((k) => k + 1);
  };

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} contentStyle={styles.container} testID="saved-lessons-screen">
      <Header title="Kaydedilen Dersler" centerTitle showBack onBack={() => safeBack(router, '/settings')} />
      {!userId ? <ErrorState message="Kaydedilen dersler için oturum açın." /> : showLoading ? (
        <View style={styles.list}>
          <Skeleton height={84} radius={RADIUS.card} />
          <Skeleton height={84} radius={RADIUS.card} />
        </View>
      ) : error ? <ErrorState message={error} onRetry={handleRetry} /> : items.length === 0 ? (
        <EmptyState title="Kaydedilen ders yok" description="Ders okuyucudaki Kaydet düğmesiyle dersleri buraya ekleyin." icon="bookmark-outline" />
      ) : items.map((item) => (
        <Card key={item.lessonId} style={styles.card}>
          <Text variant="cardTitle">{item.lessonTitle}</Text>
          <Text variant="bodySmall" tone="secondary">{item.courseTitle}</Text>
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
  card: { gap: SPACING.xs },
  cardFooter: { alignItems: 'flex-start', marginTop: SPACING.xs },
});
