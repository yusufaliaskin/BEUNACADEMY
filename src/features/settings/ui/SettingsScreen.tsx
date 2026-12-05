import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { UserId } from '@/contracts/models';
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
import {
  Button,
  Card,
  Dialog,
  Divider,
  Header,
  ListRow,
  Screen,
  Text,
} from '@/design-system/primitives';
import { DeleteAccountDialog } from './DeleteAccountDialog';


export interface SettingsScreenProps {
  readonly authRepo?: AuthRepository;
  readonly profileRepo?: SupabaseProfileRepository;
  readonly accountId?: UserId | null;
  readonly pendingOutboxCount?: number;
}

export function SettingsScreen({
  authRepo,
  profileRepo,
  accountId: accountIdProp,
  pendingOutboxCount = 0,
}: SettingsScreenProps) {
  const router = useRouter();
  const { session, signOutLocal } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);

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

  const [logoutWarningVisible, setLogoutWarningVisible] = useState(false);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);


  const performSignOut = async (clearPendingOnConfirm: boolean) => {
    setLogoutWarningVisible(false);
    await signOutMutation.mutateAsync({ clearPendingOnConfirm });
    await appServices?.transitionAccount(null);
    clearPendingProtectedPath();
    signOutLocal();
    router.replace('/(auth)/login');
  };

  const handleSignOutPress = () => {
    if (pendingOutboxCount > 0) {
      setLogoutWarningVisible(true);
      return;
    }
    void performSignOut(false);
  };

  const handleDeleteAccountConfirm = async (input: {
    readonly reauthTokenOrPassword: string;
    readonly confirmationPhrase: string;
  }) => {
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

  return (
    <Screen scroll contentStyle={styles.container} testID="settings-screen">
      <Header title="Ayarlar" subtitle="Hesap, görünüm, öğrenim ve destek" showBack onBack={() => router.back()} />

      <Text variant="label" tone="secondary" style={styles.sectionLabel}>HESAP</Text>
      <Card style={styles.card}>
        <View style={styles.accountHeader}>
          <UserAvatar accountId={accountId} profileRepo={pRepo} size={56} testID="settings-avatar" />
          <View style={styles.accountHeaderText}>
            <Text variant="sectionTitle">
              {profileQuery.data?.displayName ?? profileQuery.data?.username ?? 'Öğrenci'}
            </Text>
            <Text variant="caption" tone="secondary" testID="settings-account-email">{session?.user.email ?? 'E-posta yok'}</Text>
            {profileQuery.data?.role === 'admin' ? <Text variant="caption" tone="accent">Yönetici</Text> : null}
          </View>
        </View>
        <Divider />
        <ListRow title="Profili Düzenle" subtitle="Avatar, görünen ad ve kişisel bilgiler" onPress={() => router.push('/profile/edit')} testID="settings-account-info-row" />
        <Divider />
        <ListRow title="Giriş ve Güvenlik" subtitle="E-posta, parola, MFA ve diğer oturumlar" onPress={() => router.push('/settings/security' as never)} testID="settings-security-row" />
        <Divider />
        <ListRow title="Hesap Silme Talebi" subtitle="Kimlik doğrulamalı güvenli talep oluşturur" onPress={() => { setDeleteError(null); setDeleteNotice(null); setDeleteDialogVisible(true); }} testID="settings-delete-account-row" />
      </Card>

      <Text variant="label" tone="secondary" style={styles.sectionLabel}>KİŞİSELLEŞTİRME</Text>
      <Card style={styles.card}>
        <ListRow title="Görünüm" subtitle="Tema, Liquid Glass ve saydamlık" onPress={() => router.push('/settings/appearance' as never)} testID="settings-appearance-row" />
        <Divider />
        <ListRow title="Bildirimler" subtitle="Kurs güncellemeleri, duyurular ve hatırlatıcılar" onPress={() => router.push('/settings/notifications' as never)} testID="settings-notifications-row" />
        <Divider />
        <ListRow title="Öğrenim Tercihleri" subtitle="Hedefler, video, okuma teması ve plan" onPress={() => router.push('/settings/learning' as never)} testID="settings-learning-row" />
        <Divider />
        <ListRow title="Erişilebilirlik" subtitle="Kontrast, yazı boyutu ve okuma ölçeği" onPress={() => router.push('/settings/accessibility' as never)} testID="settings-accessibility-row" />
        <Divider />
        <ListRow title="Dil" subtitle="Türkçe / English" onPress={() => router.push('/settings/language' as never)} testID="settings-language-row" />
      </Card>

      <Text variant="label" tone="secondary" style={styles.sectionLabel}>GİZLİLİK</Text>
      <Card style={styles.card}>
        <ListRow title="Gizlilik ve Verilerim" subtitle="İzinler, veri dışa aktarma ve talepler" onPress={() => router.push('/settings/privacy' as never)} testID="settings-privacy-row" />
        <Divider />
        <ListRow title="Yasal Belgeler" subtitle="Koşullar ve veri işleme durumu" onPress={() => router.push('/settings/legal' as never)} testID="settings-legal-row" />
        <Divider />
        <ListRow title="Onaylarım" subtitle="Kabul edilen belgeler ve sürümler" onPress={() => router.push('/settings/consents' as never)} testID="settings-consents-row" />
      </Card>

      <Text variant="label" tone="secondary" style={styles.sectionLabel}>UYGULAMA</Text>
      <Card style={styles.card}>
        <ListRow title="Yazılım Güncelleme" subtitle="Sürüm kontrolü ve güvenli kurulum" onPress={() => router.push('/settings/update' as never)} testID="settings-update-row" />
        <Divider />
        <ListRow title="Yardım Merkezi" subtitle="Hesap, kurslar ve sık sorulan sorular" onPress={() => router.push('/settings/help' as never)} testID="settings-help-row" />
        <Divider />
        <ListRow title="Destek Taleplerim" subtitle="Yeni talep, geçmiş ve yanıtlar" onPress={() => router.push('/settings/support' as never)} testID="settings-support-row" />
        <Divider />
        <ListRow title="Uygulama Hakkında" subtitle="Sürüm, geliştirme geçmişi ve lisanslar" onPress={() => router.push('/settings/about' as never)} testID="settings-about-row" />
      </Card>

      {deleteNotice ? <Text variant="caption" tone="success">{deleteNotice}</Text> : null}
      <Button
        label="Çıkış Yap"
        variant="secondary"
        size="lg"
        fullWidth
        loading={signOutMutation.isPending}
        onPress={handleSignOutPress}
      />

      <Dialog
        visible={logoutWarningVisible}
        title="Bekleyen Senkronizasyon"
        message={`Cihazınızda henüz sunucuya gönderilmemiş ${pendingOutboxCount} işlem bulunuyor. Çıkış yaparsanız bu işlemler temizlenebilir.`}
        confirmLabel="Yine de Çıkış Yap"
        destructive
        onConfirm={() => void performSignOut(true)}
        onCancel={() => setLogoutWarningVisible(false)}
      />

      <DeleteAccountDialog
        visible={deleteDialogVisible}
        loading={deleteLoading}
        errorMessage={deleteError}
        passwordRequired={session?.user.providers?.includes('email') ?? true}
        onConfirm={(input) => void handleDeleteAccountConfirm(input)}
        onCancel={() => setDeleteDialogVisible(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.sm },
  accountHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  accountHeaderText: { flex: 1, gap: 2 },
  sectionLabel: { marginTop: SPACING.sm, letterSpacing: 0.8 },
});
