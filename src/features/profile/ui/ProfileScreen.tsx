import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { UserId, UserRole } from '@/contracts/models';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useProfile } from '@/features/profile/hooks/useProfile';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import {
  Avatar,
  Badge,
  Card,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  ListRow,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';

const STUDIO_ALLOWED_ROLES: readonly UserRole[] = ['admin', 'creator', 'moderator'];

const ROLE_LABELS: Record<UserRole, string> = {
  user: 'Öğrenci',
  creator: 'İçerik Üreticisi',
  moderator: 'Moderatör',
  admin: 'Yönetici',
};

export interface ProfileScreenProps {
  readonly profileRepo?: SupabaseProfileRepository;
  readonly accountId?: UserId | null;
}

export function ProfileScreen({
  profileRepo,
  accountId: accountIdProp,
}: ProfileScreenProps) {
  const router = useRouter();
  const { session, signOutLocal } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);
  const [gateVisible, setGateVisible] = useState(false);

  const appServices = useOptionalAppServices();
  const isLocalMode = Boolean(appServices?.localLearning);
  const pRepo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );

  // The local authority exposes session identity, not the remote profile table.
  const profileQuery = useProfile(pRepo, accountId);
  const localEnrollments = useQuery({
    queryKey: ['account', accountId, 'local', 'enrollments'],
    enabled: Boolean(isLocalMode && accountId && appServices?.localLearning),
    queryFn: async () => {
      const result = await appServices!.localLearning!.listEnrollments();
      if (!result.ok) throw result.error;
      return result.data.items;
    },
  });
  const stats = useMemo(() => {
    const items = localEnrollments.data ?? [];
    const completed = items.reduce((sum, item) => sum + item.progress.completedLessons, 0);
    const total = items.reduce((sum, item) => sum + item.progress.totalLessons, 0);
    return { courses: items.length, completed, total };
  }, [localEnrollments.data]);

  const profile = profileQuery.data;
  const canAccessStudio = isLocalMode
    ? profileQuery.data?.role === 'admin' || session?.role === 'admin'
    : profile ? STUDIO_ALLOWED_ROLES.includes(profile.role) : false;
  const localName = profileQuery.data?.displayName || session?.displayName || session?.user.email?.split('@')[0] || 'Öğrenci';
  const showMenu = isLocalMode ? Boolean(accountId) : Boolean(profile);

  const handleSignOut = async () => {
    try {
      await appServices?.auth?.signOut();
    } catch {
      // Local session teardown below remains authoritative for this device.
    }
    signOutLocal();
    router.replace('/(auth)/login');
  };

  const menuCard = (
    <Card style={styles.menuCard}>
      <ListRow
        title="Profili Düzenle"
        leading={<Icon name="person-outline" size={20} tone="secondary" />}
        subtitle={isLocalMode ? 'Görünen adınızı güncelleyin' : 'Ad, kullanıcı adı ve biyografi'}
        onPress={() => router.push('/profile/edit')}
      />
      <Divider />
      <ListRow
        title="Kaydedilenler"
        leading={<Icon name="bookmark-outline" size={20} tone="secondary" />}
        subtitle="Kaydettiğiniz kurslar"
        onPress={() => router.push('/saved')}
      />
      <Divider />
      {!isLocalMode ? (
        <>
          <ListRow
            title="Çalışma Takvimi"
        leading={<Icon name="calendar-outline" size={20} tone="secondary" />}
            subtitle="Günlük ve haftalık çalışma planları"
            onPress={() => router.push('/calendar')}
          />
          <Divider />
          <ListRow
            title="Bildirimler"
        leading={<Icon name="notifications-outline" size={20} tone="secondary" />}
            subtitle="Duyurular ve güncellemeler"
            onPress={() => router.push('/notifications')}
          />
          <Divider />
        </>
      ) : null}
      <ListRow
        title="Ayarlar & Güvenlik"
        leading={<Icon name="settings-outline" size={20} tone="secondary" />}
        subtitle="Tema, erişilebilirlik ve hesap"
        onPress={() => router.push('/settings')}
      />
      {canAccessStudio ? (
        <>
          <Divider />
          <ListRow
            title="İçerik Stüdyosu"
        leading={<Icon name="grid-outline" size={20} tone="secondary" />}
            subtitle="Kurs taslakları ve yayın yönetimi"
            onPress={() => router.push('/studio')}
          />
        </>
      ) : null}
      <Divider />
      <ListRow
        title="Çıkış Yap"
        leading={<Icon name="log-out-outline" size={20} tone="secondary" />}
        subtitle="Oturumu kapat"
        onPress={() => void handleSignOut()}
      />
    </Card>
  );

  return (
    <Screen scroll contentStyle={styles.container} testID="profile-screen">
      <Header title="Profil" showBack onBack={() => router.back()} />

      {isLocalMode ? (
        !accountId ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              title="Profilinizi görmek için giriş yapın"
              description="Yerel oturumunuzla ilerlemeniz ve ayarlarınız hesabınıza bağlanır."
              icon="person-circle-outline"
              actionLabel="Giriş Yap"
              onAction={() => setGateVisible(true)}
              testID="profile-guest-state"
            />
          </View>
        ) : (
          <Card style={styles.profileCard} testID="profile-local-identity">
            <View style={styles.identityRow}>
              <Avatar name={localName} size={64} />
              <View style={styles.identityText}>
                <Text variant="sectionTitle">{localName}</Text>
                <Text variant="caption" tone="secondary">
                  Yerel öğrenci oturumu
                </Text>
                <Badge label={profileQuery.data?.role === 'admin' || session?.role === 'admin' ? ROLE_LABELS.admin : ROLE_LABELS.user} tone="accent" />
              </View>
            </View>
            {session?.user.email ? (
              <Text variant="body" tone="secondary">
                {session.user.email}
              </Text>
            ) : null}
          </Card>
        )
      ) : profileQuery.isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={56} width={56} />
          <Skeleton height={20} width="60%" />
          <Skeleton height={16} width="40%" />
        </Card>
      ) : profileQuery.isError ? (
        <ErrorState
          message={profileQuery.error.safeMessage}
          onRetry={() => void profileQuery.refetch()}
        />
      ) : profile ? (
        <Card style={styles.profileCard}>
          <View style={styles.identityRow}>
            <Avatar
              name={profile.displayName ?? profile.username ?? 'Öğrenci'}
              uri={profile.avatarUrl}
              size={64}
            />
            <View style={styles.identityText}>
              <Text variant="sectionTitle">
                {profile.displayName ?? 'İsimsiz Kullanıcı'}
              </Text>
              {profile.username ? (
                <Text variant="caption" tone="secondary">
                  @{profile.username}
                </Text>
              ) : null}
              <Badge label={ROLE_LABELS[profile.role]} tone="accent" />
            </View>
          </View>
          {profile.bio ? (
            <Text variant="body" tone="secondary">
              {profile.bio}
            </Text>
          ) : null}
        </Card>
      ) : null}

      {isLocalMode && accountId ? (
        <Card style={styles.profileCard} testID="profile-learning-stats">
          <Text variant="cardTitle">Eğitim Özeti</Text>
          <View style={styles.statsRow}>
            <View style={styles.statCell}>
              <Text variant="display" tabular>{stats.courses}</Text>
              <Text variant="caption" tone="secondary">Kayıtlı kurs</Text>
            </View>
            <View style={styles.statCell}>
              <Text variant="display" tabular>{stats.completed}</Text>
              <Text variant="caption" tone="secondary">Tamamlanan ders</Text>
            </View>
            <View style={styles.statCell}>
              <Text variant="display" tabular>{stats.total}</Text>
              <Text variant="caption" tone="secondary">Toplam ders</Text>
            </View>
          </View>
        </Card>
      ) : null}

      {showMenu ? menuCard : null}

      <GuestAuthSheet
        visible={gateVisible}
        onClose={() => setGateVisible(false)}
        pendingPath="/profile"
        testID="profile-auth-sheet"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
  },
  card: {
    gap: SPACING.md,
  },
  profileCard: {
    gap: SPACING.md,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  identityText: {
    flex: 1,
    gap: SPACING.xs,
    alignItems: 'flex-start',
  },
  menuCard: {
    paddingVertical: SPACING.xs,
  },
  statsRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  statCell: {
    flex: 1,
    gap: 2,
    alignItems: 'center',
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: SPACING.xxl,
  },
});
