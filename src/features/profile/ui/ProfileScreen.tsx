import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { isAppError } from '@/contracts/errors';
import type { ThemePreference, UserId, UserRole } from '@/contracts/models';
import { canAccessStudio } from '@/features/auth/domain/permissions';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useProfile } from '@/features/profile/hooks/useProfile';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { getLearningStats } from '@/features/learning/data/learningInsightsRepository';
import { getStudyProgress } from '@/features/learning/data/studySessionRepository';
import { UserAvatar } from './UserAvatar';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { persistThemePreference } from '@/providers/themePreferenceStorage';
import { setLanguage, useLanguage } from '@/localization/languageStore';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { useContentRevealMotion } from '@/design-system/motion';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import {
  Badge,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  ErrorState,
  Header,
  Icon,
  IconButton,
  ListRow,
  Screen,
  Text,
  type IconName,
} from '@/design-system/primitives';
import { ProfileSkeleton } from '@/design-system/skeletons/ScreenSkeletons';



function chunkItems<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

const LEARNING_TOOLS: readonly {
  readonly icon: IconName;
  readonly label: string;
  readonly path: string;
}[] = [
  { icon: 'stats-chart-outline', label: 'İstatistikler', path: '/settings/stats' },
  { icon: 'calendar-outline', label: 'Takvim', path: '/settings/calendar' },
  { icon: 'flag-outline', label: 'Çalışma Planı', path: '/settings/study-plan' },
  { icon: 'time-outline', label: 'Geçmiş', path: '/settings/history' },
  { icon: 'bookmark-outline', label: 'Kaydedilen', path: '/settings/saved-lessons' },
  { icon: 'document-text-outline', label: 'Notlar', path: '/profile/notes' },
  { icon: 'color-wand-outline', label: 'Vurgular', path: '/profile/highlights' },
  { icon: 'heart-outline', label: 'Beğenilenler', path: '/profile/liked-courses' },
];

function formatMemberSince(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
}

function providerLabel(provider: string): string {
  if (provider === 'google') return 'Google';
  if (provider === 'apple') return 'Apple';
  if (provider === 'email') return 'E-posta';
  return provider;
}

const ROLE_LABELS: Record<UserRole, string> = {
  user: 'Kullanıcı',
  instructor: 'Eğitmen',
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
  const { accountId: scopedAccountId, isBootstrapping, canAccessPersonalData } =
    usePersonalAccountScope(accountIdProp);
  const accountId = canAccessPersonalData ? scopedAccountId : null;
  const { colors, themePreference, setThemePreference } = useTheme();
  const language = useLanguage();
  const { width, fontScale } = useWindowSizeClass();
  const [signOutDialogVisible, setSignOutDialogVisible] = useState(false);

  const appServices = useOptionalAppServices();
  const pRepo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );

  // The local authority exposes session identity, not the remote profile table.
  const profileQuery = useProfile(pRepo, accountId);
  const profile = canAccessPersonalData ? profileQuery.data : undefined;
  const showProfileSkeleton = useDelayedLoading(profileQuery.isLoading);
  const canOpenStudio = canAccessPersonalData && canAccessStudio(profile?.role);
  const showMenu = canAccessPersonalData && Boolean(profile);
  const summaryQuery = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'profile-learning-summary'],
    enabled: canAccessPersonalData && Boolean(accountId),
    staleTime: 60_000,
    queryFn: async () => {
      const [stats, study] = await Promise.all([
        getLearningStats(accountId!),
        getStudyProgress(accountId!).catch(() => null),
      ]);
      return { stats, study };
    },
  });

  const handleGuestThemeChange = (preference: ThemePreference) => {
    setThemePreference(preference);
    void persistThemePreference(preference);
  };

  const handleSignOut = async () => {
    try {
      await appServices?.auth?.signOut();
    } catch {
      // Local session teardown below remains authoritative for this device.
    }
    signOutLocal();
    router.replace('/(auth)/login');
  };

  const summaryItems = useMemo(
    () => [
      { key: 'enrolled', value: summaryQuery.data?.stats.enrolledCourses ?? '—', label: 'Kayıtlı kurs' },
      { key: 'completedCourses', value: summaryQuery.data?.stats.completedCourses ?? '—', label: 'Tamamlanan kurs' },
      { key: 'completedLessons', value: summaryQuery.data?.stats.completedLessons ?? '—', label: 'Tamamlanan ders' },
      { key: 'weekMinutes', value: summaryQuery.data?.study?.weekMinutes ?? '—', label: 'Haftalık dk' },
    ],
    [summaryQuery.data],
  );

  const summaryColumns = width < 420 || fontScale >= 1.25 ? 2 : 4;
  const summaryRows = useMemo(
    () => chunkItems(summaryItems, summaryColumns),
    [summaryItems, summaryColumns],
  );

  const summaryCellStyle = useMemo(() => ({
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.border.subtle,
  }), [colors.surfaceMuted, colors.border.subtle]);

  const toolIconBadgeStyle = useMemo(() => ({
    backgroundColor: colors.brand.soft,
  }), [colors.brand.soft]);

  const toolColumns = width >= 720 && fontScale < 1.25 ? 4 : 2;
  const toolRows = useMemo(
    () => chunkItems(LEARNING_TOOLS, toolColumns),
    [toolColumns],
  );

  const menuIconDangerStyle = useMemo(() => ({
    backgroundColor: colors.dangerSubtle,
  }), [colors.dangerSubtle]);
  const menuIconDefaultStyle = useMemo(() => ({
    backgroundColor: colors.brand.soft,
  }), [colors.brand.soft]);

  const renderMenuIcon = (name: IconName, danger = false) => (
    <View
      style={[
        styles.menuIconBadge,
        danger ? menuIconDangerStyle : menuIconDefaultStyle,
      ]}
    >
      <Icon
        name={name}
        size={18}
        color={danger ? colors.danger : colors.brand.primary}
      />
    </View>
  );

  const menuCard = (
    <Card style={styles.menuCard}>
      <ListRow
        title="Kaydedilenler"
        leading={renderMenuIcon('bookmark-outline')}
        subtitle="Kaydettiğiniz kurslar"
        onPress={() => router.push('/saved')}
      />
      <Divider />
      <ListRow
        title="Bildirimler"
        leading={renderMenuIcon('notifications-outline')}
        subtitle="Duyurular ve güncellemeler"
        onPress={() => router.push('/notifications')}
      />
      <Divider />
      <ListRow
        title="Ayarlar"
        leading={renderMenuIcon('settings-outline')}
        subtitle="Hesap, görünüm, öğrenim ve destek"
        onPress={() => router.push('/settings')}
      />
      {canOpenStudio ? (
        <>
          <Divider />
          <ListRow
            title="İçerik Stüdyosu"
            leading={renderMenuIcon('grid-outline')}
            subtitle="Kurs taslakları ve yayın yönetimi"
            onPress={() => router.push('/studio')}
          />
        </>
      ) : null}
      <Divider />
      <ListRow
        title="Çıkış Yap"
        leading={renderMenuIcon('log-out-outline', true)}
        subtitle="Oturumu kapat"
        onPress={() => setSignOutDialogVisible(true)}
        testID="profile-sign-out-row"
      />
    </Card>
  );

  const contentReveal = useContentRevealMotion({ active: !isBootstrapping && !profileQuery.isLoading });

  return (
    <Screen scroll contentStyle={styles.container} testID="profile-screen">
      <Animated.View style={contentReveal.animatedStyle}>
      <Header
        title="Profil"
        rightSlot={canAccessPersonalData ? (
          <IconButton
            name="settings-outline"
            variant="surface"
            accessibilityLabel="Ayarlar"
            onPress={() => router.push('/settings')}
            testID="profile-settings-shortcut"
          />
        ) : undefined}
      />

      {isBootstrapping ? (
        <ProfileSkeleton />
      ) : !canAccessPersonalData || !accountId ? (
        <View style={styles.container} testID="profile-guest-view">
          <Card style={styles.profileHeroCard} testID="profile-guest-hero">
            <View accessible={false} style={[styles.guestAvatarBadge, { backgroundColor: colors.brand.soft }]}>
              <Icon name="person-outline" size={32} color={colors.brand.primary} />
            </View>
            <View style={styles.identityCenter}>
              <Text variant="pageTitle" align="center">Devam etmek için giriş yapın</Text>
              <Text variant="body" tone="secondary" align="center">
                Profil, ilerleme ve ayarlarınız hesabınıza bağlıdır.
              </Text>
            </View>
            <View style={styles.guestCtaStack}>
              <Button
                label="Giriş Yap"
                variant="primary"
                size="lg"
                fullWidth
                onPress={() => router.push('/(auth)/login')}
                testID="profile-guest-signin"
              />
              <Button
                label="Hesap Oluştur"
                variant="secondary"
                size="lg"
                fullWidth
                onPress={() => router.push('/(auth)/register')}
                testID="profile-guest-register"
              />
            </View>
          </Card>

          <Card style={styles.card} testID="profile-guest-preferences">
            <View style={styles.prefGroup} testID="profile-guest-theme-selector">
              <Text variant="label" tone="secondary">Uygulama teması</Text>
              <View style={styles.chipRow}>
                {([
                  { value: 'system', label: 'Sistem' },
                  { value: 'light', label: 'Açık' },
                  { value: 'dark', label: 'Koyu' },
                ] as const).map((option) => (
                  <Chip
                    key={option.value}
                    label={option.label}
                    selected={themePreference === option.value}
                    onPress={() => handleGuestThemeChange(option.value)}
                    testID={`profile-guest-theme-${option.value}`}
                  />
                ))}
              </View>
            </View>
            <Divider />
            <View style={styles.prefGroup} testID="profile-guest-language-selector">
              <Text variant="label" tone="secondary">Dil</Text>
              <View style={styles.chipRow}>
                {([
                  { value: 'tr', label: 'Türkçe' },
                  { value: 'en', label: 'English' },
                ] as const).map((option) => (
                  <Chip
                    key={option.value}
                    label={option.label}
                    selected={language === option.value}
                    onPress={() => void setLanguage(option.value)}
                    testID={`profile-guest-language-${option.value}`}
                  />
                ))}
              </View>
            </View>
          </Card>

          <Card style={styles.menuCard} testID="profile-guest-info">
            <ListRow
              title="Uygulama Hakkında"
              subtitle="Sürüm ve açık kaynak lisansları"
              leading={renderMenuIcon('information-circle-outline')}
              onPress={() => router.push('/settings/about' as never)}
              testID="profile-guest-about"
            />
            <Divider />
            <ListRow
              title="Gizlilik ve Verilerim"
              subtitle="Koşullar ve veri işleme durumu"
              leading={renderMenuIcon('shield-checkmark-outline')}
              onPress={() => router.push('/settings/privacy' as never)}
              testID="profile-guest-privacy"
            />
            <Divider />
            <ListRow
              title="Koşullar ve Gizlilik"
              subtitle="Kullanım Koşulları"
              leading={renderMenuIcon('document-text-outline')}
              onPress={() => router.push('/settings/legal' as never)}
              testID="profile-guest-legal"
            />
            <Divider />
            <ListRow
              title="Destek"
              subtitle="Hesap, kurslar ve sık sorulan sorular"
              leading={renderMenuIcon('help-circle-outline')}
              onPress={() => router.push('/settings/support' as never)}
              testID="profile-guest-support"
            />
          </Card>
        </View>
      ) : showProfileSkeleton && !profile ? (
        <ProfileSkeleton />
      ) : profileQuery.isError ? (
        <ErrorState
          message={profileQuery.error.safeMessage}
          onRetry={() => void profileQuery.refetch()}
        />
      ) : profile ? (
        <Card style={styles.profileHeroCard}>
          <UserAvatar
            accountId={accountId}
            profileRepo={pRepo}
            size={92}
            testID="profile-avatar"
          />
          <View style={styles.identityCenter}>
            <Text variant="pageTitle" align="center" testID="profile-display-name">
              {profile.displayName ?? profile.username ?? 'Kullanıcı'}
            </Text>
            {profile.displayName && profile.username ? (
              <Text variant="caption" tone="secondary" testID="profile-username">@{profile.username}</Text>
            ) : null}
            <View style={styles.badgeRow}>
              <Badge label={ROLE_LABELS[profile.role]} tone="accent" />
              {session?.user.createdAt ? (
                <Text variant="caption" tone="muted">Üyelik: {formatMemberSince(session.user.createdAt)}</Text>
              ) : null}
            </View>
            <Text variant="caption" tone="muted" testID="profile-email">{session?.user.email ?? 'E-posta yok'}</Text>

            {session?.user.providers && session.user.providers.length > 0 ? (
              <View style={styles.providerBadges}>
                {session.user.providers.map((provider) => (
                  <Badge key={provider} label={providerLabel(provider)} tone="neutral" />
                ))}
              </View>
            ) : null}
            {profile.bio ? (
              <Text variant="body" tone="secondary" align="center" style={styles.bioText}>
                {profile.bio}
              </Text>
            ) : null}
          </View>
          <Button
            label="Profili Düzenle"
            variant="secondary"
            size="md"
            leadingIcon="create-outline"
            onPress={() => router.push('/profile/edit')}
            testID="profile-edit-shortcut"
            style={styles.editButton}
          />
        </Card>
      ) : null}

      {profile && (profile.firstName === null || profile.lastName === null) ? (
        <Card style={styles.card} testID="profile-complete-name-card">
          <Text variant="sectionTitle">Profilini Tamamla</Text>
          <Text variant="body" tone="secondary">
            Ad ve soyad bilgisi eksik. Hesabın ve öğrenme geçmişin korunarak tamamlayabilirsin.
          </Text>
          <Button
            label="Ad ve Soyad Ekle"
            variant="primary"
            size="md"
            fullWidth
            onPress={() => router.push('/profile/complete-name' as never)}
            testID="profile-complete-name-action"
          />
        </Card>
      ) : null}

      {showMenu && accountId ? (
        <Card style={styles.card} testID="profile-learning-summary">
          <Text variant="sectionTitle">Öğrenim Özeti</Text>
          {summaryQuery.isError ? (
            <View style={styles.summaryError}>
              <Text variant="caption" tone="danger" accessibilityRole="alert">
                {isAppError(summaryQuery.error) ? summaryQuery.error.safeMessage : 'İstatistikler yüklenemedi.'}
              </Text>
              <Button
                label="Tekrar dene"
                variant="secondary"
                size="sm"
                onPress={() => void summaryQuery.refetch()}
                testID="profile-summary-retry"
              />
            </View>
          ) : null}
          <View style={styles.summaryRows}>
            {summaryRows.map((row, rowIndex) => (
              <View key={`summary-row-${rowIndex}`} style={styles.summaryRow}>
                {row.map((metric) => (
                  <View
                    key={metric.key}
                    accessibilityRole="text"
                    accessibilityLabel={`${metric.label}: ${metric.value}`}
                    style={[
                      styles.summaryCell,
                      summaryCellStyle,
                    ]}
                  >
                    <Text variant="pageTitle" tabular numberOfLines={1}>
                      {metric.value}
                    </Text>
                    <Text
                      variant="caption"
                      tone="secondary"
                      align="center"
                      numberOfLines={2}
                      style={styles.summaryLabel}
                    >
                      {metric.label}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {showMenu && accountId ? (
        <Card style={styles.card} testID="profile-learning-tools">
          <View style={styles.toolsHeader}>
            <Text variant="sectionTitle">Öğrenim Araçları</Text>
            <Text variant="caption" tone="muted">Gerçek verileriniz</Text>
          </View>
          <View style={styles.toolRows}>
            {toolRows.map((row, rowIndex) => (
              <View key={`tool-row-${rowIndex}`} style={styles.toolRow}>
                {row.map((tool) => (
                  <Pressable
                    key={tool.path}
                    accessibilityRole="button"
                    accessibilityLabel={tool.label}
                    onPress={() => router.push(tool.path as never)}
                    style={({ pressed }) => [
                      styles.toolTile,
                      {
                        backgroundColor: pressed ? colors.surface : colors.surfaceMuted,
                        borderColor: colors.border.subtle,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                    testID={`profile-tool-${tool.path.split('/').pop()}`}
                  >
                    <View style={styles.toolTileTop}>
                      <View style={[styles.toolIcon, toolIconBadgeStyle]}>
                        <Icon name={tool.icon} size={18} color={colors.brand.primary} />
                      </View>
                      <Icon name="chevron-forward" size={16} tone="muted" />
                    </View>
                    <Text
                      variant="label"
                      numberOfLines={2}
                      style={styles.toolLabel}
                    >
                      {tool.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {showMenu ? menuCard : null}

      <Dialog
        visible={signOutDialogVisible}
        title="Çıkış Yap"
        message="Hesabınızdan çıkış yapmak istediğinize emin misiniz?"
        confirmLabel="Çıkış Yap"
        cancelLabel="Vazgeç"
        destructive
        onConfirm={() => {
          setSignOutDialogVisible(false);
          void handleSignOut();
        }}
        onCancel={() => setSignOutDialogVisible(false)}
        testID="profile-sign-out-dialog"
      />
      </Animated.View>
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
  profileHeroCard: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.xl,
  },
  identityCenter: {
    alignItems: 'center',
    gap: SPACING.xs,
    alignSelf: 'stretch',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  bioText: {
    marginTop: SPACING.xs,
  },
  editButton: {
    alignSelf: 'stretch',
    marginTop: SPACING.xs,
  },
  guestAvatarBadge: {
    width: 72,
    height: 72,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestCtaStack: {
    alignSelf: 'stretch',
    gap: SPACING.sm,
  },
  prefGroup: {
    gap: SPACING.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  toolsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  toolRows: {
    gap: SPACING.sm,
  },
  toolRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  toolTile: {
    flex: 1,
    minWidth: 0,
    minHeight: 84,
    borderRadius: RADIUS.row,
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.md,
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  toolTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toolIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolLabel: {
    minWidth: 0,
  },
  menuCard: {
    paddingVertical: SPACING.xs,
    gap: 0,
  },
  menuIconBadge: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryRows: {
    gap: SPACING.sm,
  },
  summaryError: { gap: SPACING.xs, alignItems: 'flex-start' },
  summaryRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  summaryCell: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.row,
    borderWidth: BORDER_WIDTH.thin,
  },
  summaryLabel: {
    minWidth: 0,
  },
  providerBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
});
