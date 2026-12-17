import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { DeleteAccountInput, UserId } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useSignOut } from '@/features/auth/hooks/useAuth';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useProfile } from '@/features/profile/hooks/useProfile';
import { UserAvatar } from '@/features/profile/ui/UserAvatar';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { clearPendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useContentRevealMotion } from '@/design-system/motion';
import { translateText } from '@/localization/languageStore';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Divider,
  Header,
  ListRow,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { ManualDeletionRequestBlock } from '@/features/privacy/ui/ManualDeletionRequestBlock';
import { SettingsIconBadge } from './SettingsIconBadge';


export interface SettingsScreenProps {
  readonly authRepo?: AuthRepository;
  readonly profileRepo?: SupabaseProfileRepository;
  readonly accountId?: UserId | null;
}

export function SettingsScreen({
  authRepo,
  profileRepo,
  accountId: accountIdProp,
}: SettingsScreenProps) {
  const router = useRouter();
  const { session, signOutLocal } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);
  const metrics = useWindowSizeClass();
  const isTablet = metrics.isMediumOrLarger;

  const appServices = useOptionalAppServices();
  const aRepo = useMemo(
    () => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(),
    [authRepo, appServices],
  );
  const pRepo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );

  const signOutMutation = useSignOut(aRepo);
  const profileQuery = useProfile(pRepo, accountId);

  const [signOutDialogVisible, setSignOutDialogVisible] = useState(false);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);


  const performSignOut = async (clearPendingOnConfirm: boolean) => {
    await signOutMutation.mutateAsync({ clearPendingOnConfirm });
    await appServices?.transitionAccount(null);
    clearPendingProtectedPath();
    signOutLocal();
    router.replace('/(auth)/login');
  };

  const handleSignOutPress = () => {
    setSignOutDialogVisible(true);
  };

  const handleDeleteAccountConfirm = async (input: DeleteAccountInput) => {
    setDeleteLoading(true);
    setDeleteError(null);
    const result = await aRepo.deleteAccount(input);
    setDeleteLoading(false);

    if (!result.ok) {
      setDeleteError(result.error.safeMessage);
      return;
    }

    setDeleteDialogVisible(false);
    setDeleteNotice('Hesap silme talebiniz alındı. Yetkili ekip kimlik doğrulaması sonrası talebi işleyecek.');
  };

  const contentReveal = useContentRevealMotion();

  return (
    <Screen scroll contentStyle={styles.container} testID="settings-screen">
      <Animated.View style={contentReveal.animatedStyle}>
      <Header title="Ayarlar" subtitle="Hesap, görünüm, öğrenim ve destek" showBack onBack={() => safeBack(router, '/')} />

      <Text variant="label" tone="secondary" style={styles.sectionLabel}>{translateText('HESAP')}</Text>
      <Card style={styles.listCard}>
        <View style={styles.accountHeader}>
          <UserAvatar accountId={accountId} profileRepo={pRepo} size={56} testID="settings-avatar" />
          <View style={styles.accountHeaderText}>
            {profileQuery.isLoading && !profileQuery.data ? (
              <View style={styles.profileLoading} testID="settings-profile-loading">
                <Skeleton height={20} width={140} />
                <Skeleton height={14} width={180} />
              </View>
            ) : profileQuery.isError && !profileQuery.data ? (
              <View style={styles.profileError}>
                <Text variant="caption" tone="danger" accessibilityRole="alert">
                  {profileQuery.error.safeMessage}
                </Text>
                <Button
                  label="Tekrar Dene"
                  variant="secondary"
                  size="sm"
                  onPress={() => void profileQuery.refetch()}
                  testID="settings-profile-retry"
                />
              </View>
            ) : (
              <>
                <View style={styles.accountTitleRow}>
                  <Text variant="sectionTitle" numberOfLines={1} style={styles.flexShrink} testID="settings-account-name">
                    {profileQuery.data?.displayName ?? profileQuery.data?.username ?? session?.user.email ?? 'Kullanıcı'}
                  </Text>
                  {profileQuery.data?.role === 'admin' ? <Badge label="Yönetici" tone="accent" /> : null}
                </View>
                <Text variant="caption" tone="secondary" numberOfLines={1} testID="settings-account-email">
                  {session?.user.email ?? 'E-posta yok'}
                </Text>
              </>
            )}
          </View>
        </View>
        <Divider />
        <ListRow
          title="Profili Düzenle"
          subtitle="Avatar, görünen ad ve kişisel bilgiler"
          leading={<SettingsIconBadge name="person-outline" />}
          onPress={() => router.push('/profile/edit')}
          testID="settings-account-info-row"
        />
        <Divider />
        <ListRow
          title="Giriş ve Güvenlik"
          subtitle="E-posta, parola, MFA ve diğer oturumlar"
          leading={<SettingsIconBadge name="shield-checkmark-outline" />}
          onPress={() => router.push('/settings/security' as never)}
          testID="settings-security-row"
        />
        <Divider />
        <ListRow
          title="Hesap Silme Talebi"
          subtitle="Kimlik doğrulamalı güvenli talep oluşturur"
          leading={<SettingsIconBadge name="trash-outline" tone="danger" />}
          onPress={() => { setDeleteError(null); setDeleteNotice(null); setDeleteDialogVisible(true); }}
          testID="settings-delete-account-row"
        />
      </Card>

      <View style={isTablet ? styles.sectionsGrid : styles.sectionsStack}>
        <View style={styles.sectionsStack}>
          <Text variant="label" tone="secondary" style={styles.sectionLabel}>{translateText('KİŞİSELLEŞTİRME')}</Text>
          <Card style={styles.listCard}>
            <ListRow
              title="Görünüm"
              subtitle="Tema, Liquid Glass ve saydamlık"
              leading={<SettingsIconBadge name="color-palette-outline" />}
              onPress={() => router.push('/settings/appearance' as never)}
              testID="settings-appearance-row"
            />
            <Divider />
            <ListRow
              title="Bildirimler"
              subtitle="Kurs güncellemeleri, duyurular ve hatırlatıcılar"
              leading={<SettingsIconBadge name="notifications-outline" />}
              onPress={() => router.push('/settings/notifications' as never)}
              testID="settings-notifications-row"
            />
            <Divider />
            <ListRow
              title="İzinler ve Cihaz"
              subtitle="Bildirim, fotoğraf ve biyometrik izin durumları"
              leading={<SettingsIconBadge name="options-outline" />}
              onPress={() => router.push('/settings/permissions' as never)}
              testID="settings-permissions-row"
            />
            <Divider />
            <ListRow
              title="Ana Ekran Widget'ları"
              subtitle="Ana ekran widget'larını ekleyin"
              leading={<SettingsIconBadge name="grid-outline" />}
              onPress={() => router.push('/settings/widgets' as never)}
              testID="settings-widgets-row"
            />
            <Divider />
            <ListRow
              title="Öğrenim Tercihleri"
              subtitle="Hedefler, video, okuma teması ve plan"
              leading={<SettingsIconBadge name="school-outline" />}
              onPress={() => router.push('/settings/learning' as never)}
              testID="settings-learning-row"
            />
            <Divider />
            <ListRow
              title="Erişilebilirlik"
              subtitle="Kontrast, yazı boyutu ve okuma ölçeği"
              leading={<SettingsIconBadge name="accessibility-outline" />}
              onPress={() => router.push('/settings/accessibility' as never)}
              testID="settings-accessibility-row"
            />
            <Divider />
            <ListRow
              title="Dil"
              subtitle="Türkçe / English"
              leading={<SettingsIconBadge name="globe-outline" />}
              onPress={() => router.push('/settings/language' as never)}
              testID="settings-language-row"
            />
          </Card>

          <Text variant="label" tone="secondary" style={styles.sectionLabel}>{translateText('GİZLİLİK')}</Text>
          <Card style={styles.listCard}>
            <ListRow
              title="Gizlilik ve Verilerim"
              subtitle="İzinler, veri dışa aktarma ve talepler"
              leading={<SettingsIconBadge name="lock-closed-outline" />}
              onPress={() => router.push('/settings/privacy' as never)}
              testID="settings-privacy-row"
            />
            <Divider />
            <ListRow
              title="Yasal Belgeler"
              subtitle="Koşullar ve veri işleme durumu"
              leading={<SettingsIconBadge name="document-text-outline" />}
              onPress={() => router.push('/settings/legal' as never)}
              testID="settings-legal-row"
            />
            <Divider />
            <ListRow
              title="Onaylarım"
              subtitle="Kabul edilen belgeler ve sürümler"
              leading={<SettingsIconBadge name="checkmark-circle-outline" />}
              onPress={() => router.push('/settings/consents' as never)}
              testID="settings-consents-row"
            />
          </Card>
        </View>

        <View style={styles.sectionsStack}>
          <Text variant="label" tone="secondary" style={styles.sectionLabel}>{translateText('UYGULAMA')}</Text>
          <Card style={styles.listCard}>
            <ListRow
              title="Yazılım Güncelleme"
              subtitle="Sürüm kontrolü ve güvenli kurulum"
              leading={<SettingsIconBadge name="cloud-download-outline" />}
              onPress={() => router.push('/settings/update' as never)}
              testID="settings-update-row"
            />
            <Divider />
            <ListRow
              title="Yardım Merkezi"
              subtitle="Hesap, kurslar ve sık sorulan sorular"
              leading={<SettingsIconBadge name="help-circle-outline" />}
              onPress={() => router.push('/settings/help' as never)}
              testID="settings-help-row"
            />
            <Divider />
            <ListRow
              title="Destek Taleplerim"
              subtitle="Yeni talep, geçmiş ve yanıtlar"
              leading={<SettingsIconBadge name="chatbubble-ellipses-outline" />}
              onPress={() => router.push('/settings/support' as never)}
              testID="settings-support-row"
            />
            <Divider />
            <ListRow
              title="Uygulama Hakkında"
              subtitle="Sürüm ve açık kaynak lisansları"
              leading={<SettingsIconBadge name="information-circle-outline" />}
              onPress={() => router.push('/settings/about' as never)}
              testID="settings-about-row"
            />
          </Card>
        </View>
      </View>

      <ManualDeletionRequestBlock testID="settings-manual-deletion-channel" />

      {deleteNotice ? <Text variant="caption" tone="success">{deleteNotice}</Text> : null}
      <Button
        label="Çıkış Yap"
        variant="secondary"
        size="lg"
        fullWidth
        leadingIcon="log-out-outline"
        loading={signOutMutation.isPending}
        onPress={handleSignOutPress}
        testID="settings-sign-out-button"
      />

      <Dialog
        visible={signOutDialogVisible}
        title="Çıkış Yap"
        message="Hesabınızdan çıkış yapmak istediğinize emin misiniz?"
        confirmLabel="Çıkış Yap"
        cancelLabel="Vazgeç"
        destructive
        onConfirm={() => {
          setSignOutDialogVisible(false);
          void performSignOut(false);
        }}
        onCancel={() => setSignOutDialogVisible(false)}
        testID="settings-sign-out-dialog"
      />

      <DeleteAccountDialog
        visible={deleteDialogVisible}
        loading={deleteLoading}
        errorMessage={deleteError}
        passwordRequired={session?.user.providers?.includes('email') ?? true}
        onConfirm={(input) => void handleDeleteAccountConfirm(input)}
        onCancel={() => setDeleteDialogVisible(false)}
      />
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.md },
  listCard: { paddingVertical: SPACING.xs, gap: 0 },
  accountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.md,
  },
  accountHeaderText: { flex: 1, minWidth: 0, gap: SPACING.xs },
  profileLoading: { gap: SPACING.xs },
  profileError: { gap: SPACING.xs, alignItems: 'flex-start' },
  accountTitleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap' },
  flexShrink: { flexShrink: 1 },
  sectionLabel: { marginTop: SPACING.sm, letterSpacing: 0.8 },
  sectionsStack: { gap: SPACING.md, flex: 1, minWidth: 0 },
  sectionsGrid: { flexDirection: 'row', gap: SPACING.lg, alignItems: 'flex-start' },
});
