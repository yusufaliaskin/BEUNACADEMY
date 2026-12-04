import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { listAnnouncements } from '../data/announcementsRepository';
import { Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export function AnnouncementsScreen() {
  const router = useRouter();
  const query = useQuery({
    queryKey: ['announcements', 'screen'],
    queryFn: listAnnouncements,
    staleTime: 60_000,
  });
  const items = query.data ?? [];

  return (
    <Screen scroll contentStyle={styles.container} testID="announcements-screen">
      <Header title="Duyurular" showBack onBack={() => router.back()} />
      {query.isLoading ? (
        <Card style={styles.card}><Skeleton height={80} /><Skeleton height={80} /></Card>
      ) : query.isError ? (
        <ErrorState message="Duyurular yüklenemedi." onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="Duyuru yok"
          description="Yeni duyurular yayımlandığında burada listelenir."
          icon="megaphone-outline"
        />
      ) : (
        <Card style={styles.card}>
          {items.map((item) => (
            <View key={item.id} style={styles.item}>
              <Text variant="label">{item.title}</Text>
              <Text variant="body" tone="secondary">{item.body}</Text>
              <Text variant="caption" tone="muted">{item.createdAt.slice(0, 10)}</Text>
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  item: { gap: SPACING.xs, paddingVertical: SPACING.sm },
});
