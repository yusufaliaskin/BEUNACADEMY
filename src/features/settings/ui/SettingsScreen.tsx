import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { ThemePreference, UserId } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useSignOut } from '@/features/auth/hooks/useAuth';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { usePreferences, useProfile, useUpdatePreferences } from '@/features/profile/hooks/useProfile';
import { UserAvatar } from '@/features/profile/ui/UserAvatar';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { clearPendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { useTheme } from '@/providers/ThemeProvider';
import { persistThemePreference } from '@/providers/themePreferenceStorage';
import { SPACING } from '@/design-system/tokens';
import {
  Button,
  Card,
  Dialog,
  Divider,
  Header,
  ListRow,
  Screen,
  Segment,
  Switch,
  Text,
} from '@/design-system/primitives';
import { DeleteAccountDialog } from './DeleteAccountDialog';

const THEME_OPTIONS = [
  { value: 'system', label: 'Sistem' },
  { value: 'light', label: 'Açık' },
  { value: 'dark', label: 'Koyu' },
] as const;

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
  const { themePreference, userReduceMotion, setThemePreference, setReduceMotion } = useTheme();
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
  const preferencesQuery = usePreferences(pRepo, accountId);
  const profileQuery = useProfile(pRepo, accountId);
  const updatePrefsMutation = useUpdatePreferences(pRepo, accountId);

  const [logoutWarningVisible, setLogoutWarningVisible] = useState(false);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);
  const [motionError, setMotionError] = useState<string | null>(null);

  const prefs = preferencesQuery.data;

  const handleThemeChange = (next: ThemePreference) => {
    setThemePreference(next);
    void persistThemePreference(next);
    if (accountId) updatePrefsMutation.mutate({ themePreference: next });
  };

  const handleReduceMotionToggle = (next: boolean) => {
    if (accountId) {
      setMotionError(null);
      updatePrefsMutation.mutate({ reduceMotion: next }, {
        onError: (error) => setMotionError(error.safeMessage),
      });
    } else {
      setReduceMotion(next);
    }
  };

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

      <Card style={styles.card}>
        <View style={styles.accountHeader}>
          <UserAvatar accountId={accountId} profileRepo={pRepo} size={56} testID="settings-avatar" />
          <View style={styles.accountHeaderText}>
            <Text variant="sectionTitle">
              {profileQuery.data?.displayName ?? profileQuery.data?.username ?? 'Öğrenci'}
            </Text>
            <Text variant="caption" tone="secondary">{session?.user.email ?? 'E-posta yok'}</Text>
            {profileQuery.data?.role === 'admin' ? <Text variant="caption" tone="accent">Yönetici</Text> : null}
          </View>
        </View>
        <Divider />
        <ListRow title="Profili Düzenle" subtitle="Avatar, görünen ad ve kişisel bilgiler" onPress={() => router.push('/profile/edit')} testID="settings-account-info-row" />
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Görünüm ve erişilebilirlik</Text>
        <Segment
          options={THEME_OPTIONS}
          value={prefs?.themePreference ?? themePreference}
          onChange={handleThemeChange}
          testID="settings-theme"
        />
        <Switch
          label="Hareketi Azalt"
          description="Geçiş animasyonlarını sadeleştirir"
          value={accountId ? (prefs?.reduceMotion ?? false) : userReduceMotion}
          onValueChange={handleReduceMotionToggle}
          disabled={Boolean(accountId && (!prefs || updatePrefsMutation.isPending))}
        />
        {motionError ? <Text variant="caption" tone="danger">{motionError}</Text> : null}
        <ListRow title="Görünüm" subtitle="Tema, Liquid Glass ve saydamlık" onPress={() => router.push('/settings/appearance' as never)} testID="settings-appearance-row" />
        <ListRow title="Erişilebilirlik" subtitle="Kontrast, yazı boyutu ve okuma ölçeği" onPress={() => router.push('/settings/accessibility' as never)} testID="settings-accessibility-row" />
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Hesap ve güvenlik</Text>
        <ListRow title="Giriş ve Güvenlik" subtitle="E-posta, parola, MFA ve diğer oturumlar" onPress={() => router.push('/settings/security' as never)} testID="settings-security-row" />
        <Divider />
        <ListRow title="Bildirimler" subtitle="Kurs güncellemeleri, duyurular ve hatırlatıcılar" onPress={() => router.push('/settings/notifications' as never)} testID="settings-notifications-row" />
        <Divider />
        <ListRow title="Öğrenim Tercihleri" subtitle="Hedefler, video, okuma teması ve plan" onPress={() => router.push('/settings/learning' as never)} testID="settings-learning-row" />
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Öğrenimim ve verilerim</Text>
        <ListRow title="Öğrenim İstatistikleri" subtitle="Gerçek ilerleme ve deneme özeti" onPress={() => router.push('/settings/stats' as never)} testID="settings-stats-row" />
        <Divider />
        <ListRow title="Öğrenim Takvimi" subtitle="Aylık plan ve tamamlanan dersler" onPress={() => router.push('/settings/calendar' as never)} testID="settings-calendar-row" />
        <Divider />
        <ListRow title="Çalışma Planı" subtitle="Haftalık gün bazlı hedefler" onPress={() => router.push('/settings/study-plan' as never)} testID="settings-study-plan-row" />
        <Divider />
        <ListRow title="Öğrenim Geçmişi" subtitle="Ders etkinlikleri ve son konumlar" onPress={() => router.push('/settings/history' as never)} testID="settings-history-row" />
        <Divider />
        <ListRow title="Kaydedilen Dersler" subtitle="Ders okuyucuda kaydettikleriniz" onPress={() => router.push('/settings/saved-lessons' as never)} testID="settings-saved-lessons-row" />
        <Divider />
        <ListRow title="Gizlilik ve Verilerim" subtitle="İzinler, veri dışa aktarma ve talepler" onPress={() => router.push('/settings/privacy' as never)} testID="settings-privacy-row" />
        <Divider />
        <ListRow title="Onaylarım" subtitle="Kabul edilen belgeler ve sürümler" onPress={() => router.push('/settings/consents' as never)} testID="settings-consents-row" />
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Dil, yasal ve destek</Text>
        <ListRow title="Dil" subtitle="Türkçe / English" onPress={() => router.push('/settings/language' as never)} testID="settings-language-row" />
        <Divider />
        <ListRow title="Koşullar ve Gizlilik" subtitle="Belge ve veri işleme durumu" onPress={() => router.push('/settings/legal' as never)} testID="settings-legal-row" />
        <Divider />
        <ListRow title="Yardım Merkezi" subtitle="Hesap, kurslar ve sık sorulan sorular" onPress={() => router.push('/settings/help' as never)} testID="settings-help-row" />
        <Divider />
        <ListRow title="Destek Taleplerim" subtitle="Yeni talep, geçmiş ve yanıtlar" onPress={() => router.push('/settings/support' as never)} testID="settings-support-row" />
        <Divider />
        <ListRow title="Yazılım Güncelleme" subtitle="Sürüm kontrolü ve güvenli kurulum" onPress={() => router.push('/settings/update' as never)} testID="settings-update-row" />
        <Divider />
        <ListRow title="Uygulama Hakkında" subtitle="Sürüm, geliştirme geçmişi ve lisanslar" onPress={() => router.push('/settings/about' as never)} testID="settings-about-row" />
      </Card>

      {deleteNotice ? <Text variant="caption" tone="success">{deleteNotice}</Text> : null}
      <Button
        label="Hesabı Sil"
        variant="danger"
        size="lg"
        fullWidth
        onPress={() => {
          setDeleteError(null);
          setDeleteNotice(null);
          setDeleteDialogVisible(true);
        }}
      />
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
});
