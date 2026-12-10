import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { listAnnouncements } from '../data/announcementsRepository';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useTheme } from '@/providers/ThemeProvider';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { Card, Divider, EmptyState, ErrorState, Header, Icon, OfflineBanner, Screen, Skeleton, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';

export function AnnouncementsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const online = useOnlineStatus();
  const { accountId, isBootstrapping, canAccessPersonalData } = usePersonalAccountScope();
  const query = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'announcements', 'screen'],
    queryFn: listAnnouncements,
    enabled: canAccessPersonalData && Boolean(accountId),
    staleTime: 60_000,
  });
  const items = canAccessPersonalData ? (query.data ?? []) : [];

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="announcements-screen">
      <Header title="Duyurular" showBack onBack={() => router.back()} />
      {isBootstrapping ? (
        <Card style={styles.card}><Skeleton height={80} /><Skeleton height={80} /></Card>
      ) : !canAccessPersonalData || !accountId ? (
        <EmptyState
          title="Devam etmek için giriş yapın"
          description="Bu içeriği açmak, kursa katılmak ve ilerlemenizi kaydetmek için Beün Academy hesabınızla giriş yapın."
          icon="megaphone-outline"
          actionLabel="Giriş Yap"
          onAction={() => router.push('/(auth)/login')}
          testID="announcements-guest-state"
        />
      ) : (
        <>
      <OfflineBanner visible={!online} />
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
          {items.map((item, idx) => (
            <View key={item.id} accessibilityLabel={`Duyuru: ${item.title}, ${item.createdAt.slice(0, 10)}`}>
              {idx > 0 ? <Divider /> : null}
              <View style={styles.item}>
                <View style={styles.itemHeader}>
                  <View style={[styles.iconBadge, { backgroundColor: colors.brand.soft }]}>
                    <Icon name="megaphone-outline" size={16} color={colors.brand.primary} />
                  </View>
                  <View style={styles.flex1}>
                    <Text variant="label">{item.title}</Text>
                    <Text variant="caption" tone="muted">{item.createdAt.slice(0, 10)}</Text>
                  </View>
                </View>
                <Text variant="body" tone="secondary">{item.body}</Text>
              </View>
            </View>
          ))}
        </Card>
      )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.xs },
  item: { gap: SPACING.sm, paddingVertical: SPACING.sm },
  itemHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  iconBadge: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: { flex: 1, minWidth: 0 },
});
