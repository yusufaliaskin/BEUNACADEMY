import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { UserId, UserRole } from '@/contracts/models';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useProfile } from '@/features/profile/hooks/useProfile';
import { UserAvatar } from './UserAvatar';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import {
  Badge,
  Card,
  Divider,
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
  const pRepo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );

  // The local authority exposes session identity, not the remote profile table.
  const profileQuery = useProfile(pRepo, accountId);
  const profile = profileQuery.data;
  const canAccessStudio = profile ? STUDIO_ALLOWED_ROLES.includes(profile.role) : false;
  const showMenu = Boolean(profile);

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
        subtitle="Ad, kullanıcı adı ve biyografi"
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
      <ListRow
        title="Bildirimler"
        leading={<Icon name="notifications-outline" size={20} tone="secondary" />}
        subtitle="Duyurular ve güncellemeler"
        onPress={() => router.push('/notifications')}
      />
      <Divider />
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

      {profileQuery.isLoading ? (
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
            <UserAvatar
              accountId={accountId}
              profileRepo={pRepo}
              size={64}
              testID="profile-avatar"
            />
            <View style={styles.identityText}>
              <Text variant="sectionTitle">
                {profile.displayName ?? profile.username ?? 'Öğrenci'}
              </Text>
              {profile.displayName && profile.username ? (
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
