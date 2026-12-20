import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useSafeBack } from '@/design-system/navigation/useSafeBack';
import { listAnnouncements } from '../data/announcementsRepository';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useTheme } from '@/providers/ThemeProvider';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { Card, Divider, EmptyState, ErrorState, Header, Icon, OfflineBanner, Screen, Skeleton, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { getLanguage, localeTag } from '@/localization/languageStore';

function announcementDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(localeTag(getLanguage()));
}

export function AnnouncementsScreen() {
  const router = useRouter();
  const goBack = useSafeBack();
  const { colors } = useTheme();
  const online = useOnlineStatus();
  const { isMediumOrLarger } = useWindowSizeClass();
  const { accountId, isBootstrapping, canAccessPersonalData } = usePersonalAccountScope();
  const query = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'announcements', 'screen'],
    queryFn: listAnnouncements,
    enabled: canAccessPersonalData && Boolean(accountId),
    staleTime: 60_000,
  });
  const items = canAccessPersonalData ? (query.data ?? []) : [];
  const showAnnouncementSkeleton = useDelayedLoading(query.isLoading);

  const renderAnnouncement = (item: { id: string; title: string; createdAt: string; body: string }) => (
    <View key={item.id} accessibilityLabel={`Duyuru: ${item.title}, ${item.createdAt.slice(0, 10)}`}>
      <View style={styles.item}>
        <View style={styles.itemHeader}>
          <View style={[styles.iconBadge, { backgroundColor: colors.brand.soft }]}>
            <Icon name="megaphone-outline" size={16} color={colors.brand.primary} />
          </View>
          <View style={styles.flex1}>
            <Text variant="cardTitle">{item.title}</Text>
            <Text variant="bodySmall" tone="secondary">{announcementDate(item.createdAt)}</Text>
          </View>
        </View>
        <Text variant="body" tone="secondary">{item.body}</Text>
      </View>
    </View>
  );

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="announcements-screen">
      <Header title="Duyurular" showBack onBack={goBack} />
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
      {showAnnouncementSkeleton && items.length === 0 ? (
        <Card style={styles.card}><Skeleton height={80} /><Skeleton height={80} /></Card>
      ) : query.isError ? (
        <ErrorState message="Duyurular yüklenemedi." onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="Duyuru yok"
          description="Yeni duyurular yayımlandığında burada listelenir."
          icon="megaphone-outline"
        />
      ) : isMediumOrLarger && items.length > 1 ? (
        <View style={styles.grid}>
          {(() => {
            const pairs: [typeof items[number], typeof items[number] | null][] = [];
            for (let i = 0; i < items.length; i += 2) {
              pairs.push([items[i]!, items[i + 1] ?? null]);
            }
            return pairs.map(([left, right]) => (
              <View key={left.id} style={styles.gridRow}>
                <Card style={styles.gridCard}><View style={styles.gridCell}>{renderAnnouncement(left)}</View></Card>
                <Card style={styles.gridCard}><View style={styles.gridCell}>{right ? renderAnnouncement(right) : null}</View></Card>
              </View>
            ));
          })()}
        </View>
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
                    <Text variant="cardTitle">{item.title}</Text>
                    <Text variant="bodySmall" tone="secondary">{announcementDate(item.createdAt)}</Text>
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
  grid: { gap: SPACING.md },
  gridRow: { flexDirection: 'row', gap: SPACING.md, alignItems: 'stretch' },
  gridCard: { flex: 1, minWidth: 0 },
  gridCell: { flex: 1, minWidth: 0 },
});
