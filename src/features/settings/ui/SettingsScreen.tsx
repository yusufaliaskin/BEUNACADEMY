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
import { hasHaptics } from '@/services/device/deviceCapabilities';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { clearPendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { useTheme } from '@/providers/ThemeProvider';
import { persistThemePreference } from '@/providers/themePreferenceStorage';
import { SPACING } from '@/design-system/tokens';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Divider,
  Header,
  Icon,
  ListRow,
  Screen,
  Segment,
  Switch,
  Text,
  TextField,
} from '@/design-system/primitives';
import { useReadingScale } from '@/features/learning/hooks/useReadingScale';
import { ReadingScaleControl } from '@/features/learning/ui/ReadingScaleControl';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { syncReminderSchedule } from '@/services/device/reminderScheduler';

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
  const {
    themePreference,
    highContrast,
    userReduceMotion,
    setThemePreference,
    setHighContrast,
    setReduceMotion,
    setReduceTransparency,
    setLiquidGlassMode,
    setFontScale,
  } = useTheme();
  const { session, signOutLocal } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);
  const { scale: readingScale, setScale: setReadingScale } = useReadingScale(accountId);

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
  const [othersDialogVisible, setOthersDialogVisible] = useState(false);
  const [othersBusy, setOthersBusy] = useState(false);
  const [othersMessage, setOthersMessage] = useState<string | null>(null);
  const [reminderDraft, setReminderDraft] = useState<string | null>(null);
  const [motionError, setMotionError] = useState<{ accountId: string; message: string } | null>(null);

  const prefs = preferencesQuery.data;

  const reminderValue = reminderDraft ?? prefs?.reminderTime ?? '';
  const prefsBusy = !prefs || updatePrefsMutation.isPending;

  const handleThemeChange = (next: ThemePreference) => {
    setThemePreference(next);
    void persistThemePreference(next);
    if (accountId) {
      updatePrefsMutation.mutate({ themePreference: next });
    }
  };

  const handleHighContrastToggle = (next: boolean) => {
    setHighContrast(next);
    if (accountId) {
      updatePrefsMutation.mutate({ highContrast: next });
    }
  };

  const handleReduceMotionToggle = (next: boolean) => {
    if (accountId) {
      setMotionError(null);
      updatePrefsMutation.mutate({ reduceMotion: next }, {
        onError: (error) => setMotionError({ accountId, message: error.safeMessage }),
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
      <Header title="Ayarlar & Güvenlik" showBack onBack={() => router.back()} />

      <Card style={styles.card}>
        <View style={styles.accountHeader}>
          <UserAvatar accountId={accountId} profileRepo={pRepo} size={48} testID="settings-avatar" />
          <View style={styles.accountHeaderText}>
            <Text variant="sectionTitle">
              {profileQuery.data?.displayName ?? profileQuery.data?.username ?? 'Öğrenci'}
            </Text>
            <Text variant="caption" tone="secondary">{session?.user.email ?? 'E-posta yok'}</Text>
          </View>
        </View>
        <Divider />
        <ListRow
          title="E-posta Değiştir"
          subtitle="Doğrulama bağlantısı yeni adrese gönderilir"
          onPress={() => router.push('/settings/email' as never)}
          testID="settings-change-email-row"
        />
        <Divider />
        <ListRow
          title="Parola Değiştir"
          subtitle="Mevcut parolanızı doğrulayarak güncelleyin"
          onPress={() => router.push('/settings/password' as never)}
          testID="settings-change-password-row"
        />
        <Divider />
        <ListRow
          title="Hesap Bilgileri"
          subtitle="Görünen ad ve profil bilgileri"
          onPress={() => router.push('/profile/edit')}
          testID="settings-account-info-row"
        />
        <Divider />
        <ListRow
          title="Bildirimler"
          subtitle="Uygulama içi bildirim kutusu"
          trailing={<Badge label="Açık" tone="success" />}
          onPress={() => router.push('/notifications')}
          testID="settings-notifications-row"
        />
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Bağlı Hesaplar</Text>
        <Text variant="caption" tone="secondary">Bu hesapla ilişkili oturum açma sağlayıcıları</Text>
        <View style={styles.providerRow}>
          {(session?.user.providers ?? []).map((provider) => (
            <Badge
              key={provider}
              label={provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : provider === 'email' ? 'E-posta' : provider}
              tone="neutral"
            />
          ))}
        </View>
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Güvenlik</Text>
        <ListRow
          title="Uygulama Kilidi"
          subtitle="Biyometrik doğrulama ve otomatik kilit süresi"
          onPress={() => router.push('/settings/app-lock' as never)}
          testID="settings-app-lock-row"
        />
        <Divider />
        <ListRow
          title="İki Aşamalı Doğrulama"
          subtitle="Kimlik doğrulayıcı uygulamasıyla ek güvenlik"
          onPress={() => router.push('/settings/mfa' as never)}
          testID="settings-mfa-row"
        />
        <Divider />
        <ListRow
          title="Diğer Oturumlardan Çıkış"
          subtitle="Bu hesaba açık diğer tüm cihaz oturumlarını sonlandırır"
          leading={<Icon name="shield-checkmark-outline" size={20} tone="secondary" />}
          onPress={() => setOthersDialogVisible(true)}
          testID="settings-sign-out-others-row"
        />
        {othersMessage ? <Text variant="caption" tone={othersMessage.startsWith('Diğer') ? 'success' : 'danger'}>{othersMessage}</Text> : null}
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Görünüm</Text>
        <Segment
          options={THEME_OPTIONS}
          value={prefs?.themePreference ?? themePreference}
          onChange={handleThemeChange}
        />
        <Divider />
        <Switch
          label="Yüksek Kontrast"
          description="Metin ve kenarlık kontrastını artırır"
          value={prefs?.highContrast ?? highContrast}
          onValueChange={handleHighContrastToggle}
        />
        <Switch
          label="Hareketi Azalt"
          description="Geçiş animasyonlarını sadeleştirir"
          value={accountId ? (prefs?.reduceMotion ?? false) : userReduceMotion}
          onValueChange={handleReduceMotionToggle}
          disabled={Boolean(accountId && (!prefs || updatePrefsMutation.isPending))}
        />
        {motionError?.accountId === accountId ? <Text tone="danger">{motionError.message}</Text> : null}
        <Divider />
        <Text variant="caption" tone="secondary">Liquid Glass görünümü</Text>
        <Segment
          options={[{ value: 'full', label: 'Tam' }, { value: 'reduced', label: 'Azaltılmış' }, { value: 'flat', label: 'Sade' }]}
          value={prefs?.liquidGlassMode ?? 'full'}
          onChange={(value) => {
            const mode = value as 'full' | 'reduced' | 'flat';
            setLiquidGlassMode(mode);
            if (accountId) updatePrefsMutation.mutate({ liquidGlassMode: mode });
          }}
        />
        <Switch
          label="Titreşim"
          description={hasHaptics() ? 'Buton etkileşimlerinde hafif titreşim' : 'PENDING_NATIVE_BUILD: haptics modülü bu buildde yok'}
          value={prefs?.hapticsEnabled ?? true}
          onValueChange={(next) => updatePrefsMutation.mutate({ hapticsEnabled: next })}
          disabled={!hasHaptics() || prefsBusy}
        />
        <Switch
          label="Azaltılmış saydamlık"
          description="Glass yüzeylerde opak fallback kullanılır"
          value={prefs?.reduceTransparency ?? false}
          onValueChange={(next) => {
            setReduceTransparency(next);
            if (accountId) updatePrefsMutation.mutate({ reduceTransparency: next });
          }}
        />
        <Text variant="caption" tone="secondary">Yazı boyutu</Text>
        <Segment
          options={[{ value: '0.9', label: 'Küçük' }, { value: '1', label: 'Normal' }, { value: '1.1', label: 'Büyük' }, { value: '1.2', label: 'Çok büyük' }]}
          value={String(prefs?.fontScale ?? 1)}
          onChange={(value) => {
            setFontScale(Number(value));
            if (accountId) updatePrefsMutation.mutate({ fontScale: Number(value) });
          }}
        />
        <Divider />
        <ReadingScaleControl
          scale={readingScale}
          onChange={setReadingScale}
          label="Okuma boyutu (ders okuyucu)"
          testID="settings-reading-size"
        />
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Öğrenim Tercihleri</Text>
        <Text variant="caption" tone="secondary">Günlük hedef</Text>
        <Segment
          options={[{ value: '15', label: '15 dk' }, { value: '30', label: '30 dk' }, { value: '45', label: '45 dk' }, { value: '60', label: '60 dk' }]}
          value={String(prefs?.dailyGoalMinutes ?? 30)}
          onChange={(value) => updatePrefsMutation.mutate({ dailyGoalMinutes: Number(value) })}
        />
        <Text variant="caption" tone="secondary">Haftalık hedef</Text>
        <Segment
          options={[{ value: '0', label: 'Kapalı' }, { value: '60', label: '1 sa' }, { value: '120', label: '2 sa' }, { value: '180', label: '3 sa' }, { value: '300', label: '5 sa' }]}
          value={String(prefs?.weeklyGoalMinutes ?? 0)}
          onChange={(value) => updatePrefsMutation.mutate({ weeklyGoalMinutes: Number(value) })}
        />
        <Text variant="caption" tone="secondary">Ders okuma teması</Text>
        <Segment
          options={[{ value: 'system', label: 'Sistem' }, { value: 'light', label: 'Açık' }, { value: 'dark', label: 'Koyu' }, { value: 'sepia', label: 'Sepya' }]}
          value={prefs?.readingTheme ?? 'system'}
          onChange={(value) => updatePrefsMutation.mutate({ readingTheme: value as 'system' | 'light' | 'dark' | 'sepia' })}
        />
        <Text variant="caption" tone="secondary">Varsayılan video hızı</Text>
        <Segment
          options={[{ value: '0.75', label: '0.75x' }, { value: '1', label: '1x' }, { value: '1.25', label: '1.25x' }, { value: '1.5', label: '1.5x' }]}
          value={String(prefs?.defaultVideoSpeed ?? 1)}
          onChange={(value) => updatePrefsMutation.mutate({ defaultVideoSpeed: Number(value) })}
        />
        <Switch
          label="Otomatik sonraki ders"
          description="Tamamlanan yazılı dersten sonra sıradaki ders açılır"
          value={prefs?.autoNextLesson ?? false}
          onValueChange={(next) => updatePrefsMutation.mutate({ autoNextLesson: next })}
          disabled={prefsBusy}
        />
        <Divider />
        <ListRow
          title="Öğrenim Takvimi"
          subtitle="Aylık plan ve tamamlanan dersler"
          onPress={() => router.push('/settings/calendar' as never)}
          testID="settings-calendar-row"
        />
        <Divider />
        <ListRow
          title="Çalışma Planı"
          subtitle="Haftalık gün bazlı hedefler"
          onPress={() => router.push('/settings/study-plan' as never)}
          testID="settings-study-plan-row"
        />
        <Divider />
        <ListRow
          title="Öğrenim Geçmişi"
          subtitle="Ders etkinlikleri ve son konumlar"
          onPress={() => router.push('/settings/history' as never)}
          testID="settings-history-row"
        />
        <Divider />
        <ListRow
          title="Öğrenim İstatistikleri"
          subtitle="Gerçek ilerleme ve sınav kayıtlarından özet"
          onPress={() => router.push('/settings/stats' as never)}
          testID="settings-stats-row"
        />
        <Divider />
        <ListRow
          title="Kaydedilen Dersler"
          subtitle="Ders okuyucuda kaydettiğiniz dersler"
          onPress={() => router.push('/settings/saved-lessons' as never)}
          testID="settings-saved-lessons-row"
        />
        <Divider />
        <ListRow
          title="Hatırlatıcı Ayarları"
          subtitle="Gün, saat ve etkinleştirme"
          onPress={() => router.push('/settings/reminders' as never)}
          testID="settings-reminders-row"
        />
        <TextField
          label="Öğrenim hatırlatma saati"
          accessibilityLabel="Öğrenim hatırlatma saati"
          placeholder="SS:DD (ör. 20:30)"
          value={reminderValue}
          onChangeText={setReminderDraft}
          keyboardType="numbers-and-punctuation"
          maxLength={5}
        />
        <Button
          label="Hatırlatma Saatini Kaydet"
          variant="secondary"
          size="md"
          fullWidth
          loading={updatePrefsMutation.isPending}
          disabled={prefsBusy || (reminderValue.length > 0 && !/^([01]\d|2[0-3]):[0-5]\d$/.test(reminderValue))}
          onPress={() => updatePrefsMutation.mutate({ reminderTime: reminderValue.trim() ? reminderValue.trim() : null })}
        />
        {updatePrefsMutation.error && updatePrefsMutation.variables &&
        Object.keys(updatePrefsMutation.variables).some((key) =>
          ['dailyGoalMinutes', 'weeklyGoalMinutes', 'autoNextLesson', 'defaultVideoSpeed', 'reminderTime'].includes(key))
          ? <Text variant="caption" tone="danger">{updatePrefsMutation.error.safeMessage}</Text> : null}
      </Card>

      {prefs ? (
        <Card style={styles.card}>
          <Text variant="cardTitle">Bildirim Tercihleri</Text>
          <Switch
            label="Kurs Güncellemeleri"
            disabled={updatePrefsMutation.isPending}
            value={prefs.notifyCourseUpdates}
            onValueChange={(next) =>
              updatePrefsMutation.mutate({ notifyCourseUpdates: next })
            }
          />
          {prefs.notifyAnnouncements !== undefined ? <Switch
            label="Duyurular"
            disabled={updatePrefsMutation.isPending}
            value={prefs.notifyAnnouncements}
            onValueChange={(next) => updatePrefsMutation.mutate({ notifyAnnouncements: next })}
          /> : null}
          <Switch
            label="Ders Hatırlatmaları"
            disabled={updatePrefsMutation.isPending}
            value={prefs.remindersEnabled}
            onValueChange={(next) =>
              updatePrefsMutation.mutate(
                { remindersEnabled: next },
                {
                  onSuccess: () => {
                    if (!accountId) return;
                    const days = prefs.reminderDays
                      ? prefs.reminderDays.split(',').map(Number).filter((day) => day >= 1 && day <= 7)
                      : [];
                    void syncReminderSchedule({
                      accountId,
                      enabled: next,
                      time: prefs.reminderTime ?? '20:00',
                      days,
                    });
                  },
                },
              )
            }
          />
          {updatePrefsMutation.error && updatePrefsMutation.variables &&
            Object.keys(updatePrefsMutation.variables).some((key) => key.startsWith('notify') || key === 'remindersEnabled')
            ? <Text tone="danger">{updatePrefsMutation.error.safeMessage}</Text> : null}
        </Card>
      ) : null}

      <Card style={styles.card}>
        <Text variant="cardTitle">Tercihler & Bilgi</Text>
        <ListRow
          title="Dil"
          subtitle={prefs?.language === 'en' ? 'English' : 'Türkçe'}
          trailing={<Badge label={prefs?.language === 'en' ? 'English' : 'Türkçe'} tone="success" />}
          onPress={() => router.push('/settings/language' as never)}
          testID="settings-language-row"
        />
        <Divider />
        <ListRow
          title="Yazılım Güncelleme"
          subtitle="Sürüm kontrolü ve uygulama güncellemesi"
          onPress={() => router.push('/settings/update' as never)}
          testID="settings-update-row"
        />
        <Divider />
        <ListRow
          title="Uygulama Hakkında"
          subtitle="Sürüm, kapsam ve veri kaynağı"
          onPress={() => router.push('/settings/about' as never)}
          testID="settings-about-row"
        />
        <Divider />
        <ListRow
          title="Gizlilik ve Verilerim"
          subtitle="İsteğe bağlı izinler, veri dışa aktarma ve talepler"
          onPress={() => router.push('/settings/privacy' as never)}
          testID="settings-privacy-row"
        />
        <Divider />
        <ListRow
          title="Onaylarım"
          subtitle="Kabul ettiğiniz belgeler ve sürümleri"
          onPress={() => router.push('/settings/consents' as never)}
          testID="settings-consents-row"
        />
        <Divider />
        <ListRow
          title="Koşullar & Gizlilik"
          subtitle="Veri işleme ve kurumsal metin durumu"
          onPress={() => router.push('/settings/legal' as never)}
          testID="settings-legal-row"
        />
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Destek</Text>
        <ListRow
          title="Destek Talepleri"
          subtitle="Teknik sorun veya özellik önerisi gönderin"
          onPress={() => router.push('/settings/support' as never)}
          testID="settings-support-row"
        />
        <Divider />
        <ListRow
          title="Yardım Merkezi"
          subtitle="Hesap, kurslar, dersler ve teknik sorunlar"
          onPress={() => router.push('/settings/help' as never)}
          testID="settings-help-row"
        />
        <Divider />
        <Text variant="caption" tone="secondary">
          Kurumsal destek için üniversite bilgi işlem biriminizle iletişime geçebilirsiniz.
          Uygulama içinde onaysız bir destek adresi yayımlanmaz.
        </Text>
      </Card>

      <View style={styles.dangerActions}>
        <Button
          label="Çıkış Yap"
          variant="secondary"
          size="lg"
          fullWidth
          loading={signOutMutation.isPending}
          onPress={handleSignOutPress}
        />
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
        {deleteNotice ? (
          <Text variant="caption" tone="success">{deleteNotice}</Text>
        ) : null}
      </View>

      <Dialog
        visible={othersDialogVisible}
        title="Diğer Oturumlardan Çıkış"
        message="Bu hesaba bağlı diğer tüm cihazlardaki oturumlar kapatılacak. Bu cihazdaki oturumunuz açık kalır."
        confirmLabel={othersBusy ? 'İşleniyor…' : 'Çıkış Yap'}
        onConfirm={() => {
          if (othersBusy) return;
          setOthersBusy(true);
          void (async () => {
            const result = aRepo.signOutOthers ? await aRepo.signOutOthers() : { ok: false as const, error: { safeMessage: 'Bu sürümde desteklenmiyor.' } };
            setOthersBusy(false);
            setOthersDialogVisible(false);
            setOthersMessage(result.ok ? 'Diğer oturumlar kapatıldı.' : result.error.safeMessage);
          })();
        }}
        onCancel={() => setOthersDialogVisible(false)}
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
  container: {
    gap: SPACING.lg,
  },
  card: {
    gap: SPACING.md,
  },
  accountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  providerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  accountHeaderText: {
    flex: 1,
    gap: 2,
  },
  dangerActions: {
    gap: SPACING.md,
  },
});
