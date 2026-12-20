import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery } from '@tanstack/react-query';
import type { AppNotification, UserId } from '@/contracts/models';
import { SupabaseNotificationRepository } from '@/features/notifications/data/supabaseNotificationRepository';
import { listAnnouncements } from '@/features/notifications/data/announcementsRepository';
import { validateNotificationRoute } from '@/features/notifications/domain/routeAllowlist';
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from '@/features/notifications/hooks/useNotifications';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { getLanguage, localeTag } from '@/localization/languageStore';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import {
  Badge,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  OfflineBanner,
  Screen,
  Snackbar,
  Text,
} from '@/design-system/primitives';
import { NotificationListSkeleton } from '@/design-system/skeletons/ScreenSkeletons';

type NotificationFilter = 'all' | 'unread';

export interface NotificationsScreenProps {
  readonly notificationRepo?: SupabaseNotificationRepository;
  readonly accountId?: UserId | null;
  readonly pushProviderAvailable?: boolean;
}

export function NotificationsScreen({
  notificationRepo,
  accountId: accountIdProp,
  pushProviderAvailable = false,
}: NotificationsScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const online = useOnlineStatus();
  const { accountId: scopedAccountId, isBootstrapping, canAccessPersonalData } =
    usePersonalAccountScope(accountIdProp);
  const accountId = canAccessPersonalData ? scopedAccountId : null;

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => notificationRepo ?? appServices?.notifications ?? new SupabaseNotificationRepository(),
    [notificationRepo, appServices],
  );
  const notificationsQuery = useNotifications(repo, accountId);
  const showNotificationsSkeleton = useDelayedLoading(notificationsQuery.isLoading);
  const markReadMutation = useMarkNotificationRead(repo, accountId);
  const markAllMutation = useMarkAllNotificationsRead(repo, accountId);

  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [routeNotice, setRouteNotice] = useState<string | null>(null);
  const announcementsQuery = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'announcements', 'feed'],
    queryFn: listAnnouncements,
    enabled: canAccessPersonalData && Boolean(accountId),
  });
  const announcements = announcementsQuery.data ?? [];

  const items = useMemo(() => notificationsQuery.data?.pages.flatMap((page) => page.items) ?? [], [notificationsQuery.data?.pages]);
  const unreadCount = useMemo(() => items.filter((i) => !i.read).length, [items]);
  const filteredItems = useMemo(
    () => (filter === 'unread' ? items.filter((i) => !i.read) : items),
    [filter, items],
  );

  const handlePressNotification = async (item: AppNotification) => {
    setRouteNotice(null);
    if (!item.read) {
      markReadMutation.mutate(item.id);
    }

    if (!item.screenRoute) return;

    const validated = validateNotificationRoute(item.screenRoute);
    if (!validated.ok) {
      setRouteNotice(validated.error.safeMessage);
      return;
    }

    if (validated.data) {
      if (item.kind === 'course' && appServices?.catalog) {
        const courseId = validated.data.split('/')[2] ?? '';
        const course = courseId ? await appServices.catalog.getCourse(courseId) : null;
        if (course && !course.ok) {
          setRouteNotice('Bu kurs artık yayında değil. Bildirim bağlantısı açılamıyor.');
          return;
        }
      }
      router.push(validated.data as never);
    }
  };

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="notifications-screen">
      <Header
        title="Bildirimler"
        showBack
        onBack={() => safeBack(router, '/(tabs)/home')}
        rightSlot={
          canAccessPersonalData && unreadCount > 0 ? (
            <Button
              label="Tümünü Oku"
              variant="ghost"
              size="sm"
              onPress={() => markAllMutation.mutate()}
            />
          ) : undefined
        }
      />

      {isBootstrapping ? (
        <NotificationListSkeleton />
      ) : !canAccessPersonalData || !accountId ? (
        <Card style={styles.guestCard} testID="notifications-guest-state">
          <View style={[styles.guestIconBadge, { backgroundColor: colors.brand.soft }]}>
            <Icon name="notifications-outline" size={28} color={colors.brand.primary} />
          </View>
          <Text variant="sectionTitle" align="center">Devam etmek için giriş yapın</Text>
          <Text variant="body" tone="secondary" align="center">
            Bu içeriği açmak, kursa katılmak ve ilerlemenizi kaydetmek için Beün Academy hesabınızla giriş yapın.
          </Text>
          <View style={styles.guestActions}>
            <Button
              label="Giriş Yap"
              variant="primary"
              size="lg"
              fullWidth
              onPress={() => router.push('/(auth)/login')}
              testID="notifications-guest-signin"
            />
            <Button
              label="Hesap Oluştur"
              variant="secondary"
              size="lg"
              fullWidth
              onPress={() => router.push('/(auth)/register')}
              testID="notifications-guest-register"
            />
          </View>
        </Card>
      ) : (
        <>
          <OfflineBanner visible={!online} />

          {!pushProviderAvailable ? (
            <View
              style={[
                styles.infoBanner,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.border.subtle,
                  borderRadius: RADIUS.row,
                },
              ]}
            >
              <Icon name="information-circle-outline" size={18} tone="secondary" />
              <Text variant="caption" tone="secondary" style={styles.flex1}>
                Push bildirimleri bu cihazda etkin değil — bildirimler uygulama içinden güncellenir.
              </Text>
            </View>
          ) : null}

          {announcements.length > 0 ? (
            <Card style={styles.card} testID="announcements-feed">
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleRow}>
                  <View style={[styles.iconBadge, { backgroundColor: colors.brand.soft }]}>
                    <Icon name="megaphone-outline" size={16} color={colors.brand.primary} />
                  </View>
                  <Text variant="sectionTitle">Duyurular</Text>
                </View>
                <Button label="Tümü" variant="ghost" size="sm" onPress={() => router.push('/announcements' as never)} />
              </View>
              {announcements.slice(0, 2).map((item, idx) => (
                <View key={item.id}>
                  {idx > 0 ? <Divider /> : null}
                  <View style={styles.announcement}>
                    <Text variant="cardTitle">{item.title}</Text>
                    <Text variant="body" tone="secondary">{item.body}</Text>
                    <Text variant="caption" tone="muted">{item.createdAt.slice(0, 10)}</Text>
                  </View>
                </View>
              ))}
            </Card>
          ) : null}

          {items.length > 0 ? (
            <View style={styles.filterRow} testID="notifications-filter-row">
              <Chip
                label={`Tümü (${items.length})`}
                selected={filter === 'all'}
                onPress={() => setFilter('all')}
              />
              <Chip
                label={`Okunmamış (${unreadCount})`}
                selected={filter === 'unread'}
                onPress={() => setFilter('unread')}
              />
            </View>
          ) : null}

          {showNotificationsSkeleton && items.length === 0 ? (
            <NotificationListSkeleton />
          ) : notificationsQuery.isError ? (
            <ErrorState
              message={notificationsQuery.error.safeMessage}
              onRetry={() => void notificationsQuery.refetch()}
            />
          ) : items.length === 0 ? (
            <EmptyState
              title="Bildirim yok"
              description="Yeni ders ve ilerleme bildirimleriniz burada listelenir."
              icon="notifications-outline"
            />
          ) : filteredItems.length === 0 ? (
            <EmptyState
              title="Okunmamış bildirim yok"
              description="Tüm bildirimlerinizi okudunuz."
              icon="checkmark-circle-outline"
              actionLabel="Tümünü Göster"
              onAction={() => setFilter('all')}
            />
          ) : (
            <>
              {filteredItems.map((item) => (
                  <Card key={item.id} style={styles.notificationCard}
                    accessibilityLabel={`${item.title}, ${item.read ? 'Okundu' : 'Yeni'}, ${item.createdAt ? new Date(item.createdAt).toLocaleDateString(localeTag(getLanguage())) : ''}, ${item.body ?? ''}`}
                    onPress={() => void handlePressNotification(item)}>
                    <View style={styles.notificationHeader}>
                      <View
                        style={[
                          styles.iconBadge,
                          { backgroundColor: item.read ? colors.surfaceMuted : colors.brand.soft },
                        ]}
                      >
                        <Icon
                          name={item.kind === 'course' ? 'book-outline' : 'notifications-outline'}
                          size={18}
                          color={item.read ? colors.text.secondary : colors.brand.primary}
                        />
                      </View>
                      <View style={styles.flex1}>
                        <Text variant="cardTitle">{item.title}</Text>
                        <Text variant="bodySmall" tone="secondary">
                          {item.createdAt ? new Date(item.createdAt).toLocaleDateString(localeTag(getLanguage())) : ''}
                        </Text>
                      </View>
                        <Badge
                          label={item.read ? 'Okundu' : 'Yeni'}
                          tone={item.read ? 'neutral' : 'accent'}
                        />
                    </View>
                    {item.body ? <Text variant="body" tone="secondary">{item.body}</Text> : null}
                  </Card>
              ))}
            {notificationsQuery.hasNextPage ? (
              <Button
                label="Daha fazla yükle"
                accessibilityLabel="Daha fazla yükle"
                loading={notificationsQuery.isFetchingNextPage}
                onPress={() => {
                  if (!notificationsQuery.isFetchingNextPage) void notificationsQuery.fetchNextPage();
                }}
              />
            ) : null}
            </>
          )}
        </>
      )}

      <Snackbar visible={Boolean(routeNotice)} message={routeNotice ?? ''} tone="danger" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.md,
  },
  flex1: { flex: 1 },
  card: {
    gap: SPACING.xs,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  announcement: {
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
  notificationCard: { gap: SPACING.sm },
  notificationHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  guestCard: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.xl,
  },
  guestIconBadge: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestActions: {
    alignSelf: 'stretch',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
});
