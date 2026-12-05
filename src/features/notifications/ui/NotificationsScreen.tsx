import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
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
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Header,
  ListRow,
  Screen,
  Skeleton,
  Snackbar,
  Text,
} from '@/design-system/primitives';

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
  const { session } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => notificationRepo ?? appServices?.notifications ?? new SupabaseNotificationRepository(),
    [notificationRepo, appServices],
  );
  const notificationsQuery = useNotifications(repo, accountId);
  const markReadMutation = useMarkNotificationRead(repo, accountId);
  const markAllMutation = useMarkAllNotificationsRead(repo, accountId);

  const [routeNotice, setRouteNotice] = useState<string | null>(null);
  const announcementsQuery = useQuery({
    queryKey: ['announcements', 'feed', accountId],
    queryFn: listAnnouncements,
    enabled: Boolean(accountId),
  });
  const announcements = announcementsQuery.data ?? [];

  const items = notificationsQuery.data?.items ?? [];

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
    <Screen scroll contentStyle={styles.container} testID="notifications-screen">
      <Header
        title="Bildirimler"
        showBack
        onBack={() => router.back()}
        rightSlot={
          items.some((i) => !i.read) ? (
            <Button
              label="Tümünü Oku"
              variant="ghost"
              size="md"
              onPress={() => markAllMutation.mutate()}
            />
          ) : undefined
        }
      />

      {!pushProviderAvailable ? (
        <View
          style={[
            styles.infoBanner,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.border.subtle,
              borderRadius: RADIUS.md,
            },
          ]}
        >
          <Text variant="caption" tone="secondary">
            Push bildirimleri bu cihazda etkin değil — bildirimler uygulama içinden güncellenir.
          </Text>
        </View>
      ) : null}

      {announcements.length > 0 ? (
        <Card style={styles.card} testID="announcements-feed">
          <View style={styles.sectionHeader}>
            <Text variant="sectionTitle">Duyurular</Text>
            <Button label="Tümü" variant="ghost" size="md" onPress={() => router.push('/announcements' as never)} />
          </View>
          {announcements.map((item) => (
            <View key={item.id} style={styles.announcement}>
              <Text variant="label">{item.title}</Text>
              <Text variant="body" tone="secondary">{item.body}</Text>
              <Text variant="caption" tone="muted">{item.createdAt.slice(0, 10)}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {notificationsQuery.isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={24} width="70%" />
          <Skeleton height={24} width="50%" />
        </Card>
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
      ) : (
        <Card style={styles.card}>
          {items.map((item) => (
            <ListRow
              key={item.id}
              title={item.title}
              subtitle={item.body ?? undefined}
              trailing={
                <View style={styles.notificationMeta}>
                  <Badge
                    label={item.read ? 'Okundu' : 'Yeni'}
                    tone={item.read ? 'neutral' : 'accent'}
                  />
                  <Text variant="caption" tone="muted">
                    {item.createdAt ? new Date(item.createdAt).toLocaleDateString('tr-TR') : ''}
                  </Text>
                </View>
              }
              onPress={() => void handlePressNotification(item)}
            />
          ))}
        </Card>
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
    borderWidth: 1,
    padding: SPACING.md,
  },
  card: {
    gap: SPACING.xs,
  },
  announcement: {
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
  notificationMeta: { alignItems: 'flex-end', gap: 2 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
