import React, { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { getLanguage, translateText } from '@/localization/languageStore';
import { useRouter } from 'expo-router';
import { isAppError } from '@/contracts/errors';
import type { DeleteAccountInput } from '@/contracts/models';
import { safeBack } from '@/design-system/navigation/safeBack';
import { SPACING } from '@/design-system/tokens';
import { Badge, Button, Card, Divider, ErrorState, Header, Screen, Skeleton, Switch, Text } from '@/design-system/primitives';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { DeleteAccountDialog } from '@/features/settings/ui/DeleteAccountDialog';
import { ManualDeletionRequestBlock } from './ManualDeletionRequestBlock';
import {
  createPrivacyRequest, exportAccountData, getPrivacyPreferences, listPrivacyRequests,
  updatePrivacyPreferences, type PrivacyRequest,
} from '../data/privacyRepository';

const REQUEST_LABELS: Record<string, string> = { export: 'Veri dışa aktarma', deletion: 'Hesap silme talebi', account_deletion: 'Hesap silme talebi', access: 'Kişisel veri erişim talebi' };
const STATUS_LABELS: Record<string, string> = { pending: 'Bekliyor', in_review: 'İnceleniyor', in_progress: 'İşleniyor', completed: 'Tamamlandı', rejected: 'Reddedildi' };

export function PrivacyScreen() {
  const router = useRouter();
  const { session } = useAuthGate();
  const appServices = useOptionalAppServices();
  const authRepo = useMemo(
    () => appServices?.auth ?? new SupabaseAuthRepository(),
    [appServices],
  );
  const userId = session?.user.id ?? null;
  const [preferences, setPreferences] = useState({ analyticsOptIn: false, marketingOptIn: false });
  const [requests, setRequests] = useState<PrivacyRequest[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [preferenceBusy, setPreferenceBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    Promise.all([getPrivacyPreferences(userId), listPrivacyRequests(userId)])
      .then(([prefs, items]) => {
        if (!active) return;
        setPreferences(prefs);
        setRequests(items);
      })
      .catch(() => { if (active) setLoadError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, reloadKey]);

  const toggle = async (key: 'analyticsOptIn' | 'marketingOptIn', value: boolean) => {
    if (!userId || preferenceBusy) return;
    setPreferenceBusy(true);
    setError(null);
    const next = { ...preferences, [key]: value };
    setPreferences(next);
    try {
      await updatePrivacyPreferences(userId, next);
    } catch {
      setPreferences(preferences);
      setError('Tercih kaydedilemedi.');
    } finally {
      setPreferenceBusy(false);
    }
  };

  const runRequest = async (type: PrivacyRequest['requestType']) => {
    if (!userId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (type === 'export') {
        const target = await exportAccountData(userId, session?.user.email ?? null);
        setMessage(`Verileriniz oluşturuldu: ${target}`);
      }
      await createPrivacyRequest(userId, type);
      setRequests(await listPrivacyRequests(userId));
      if (type !== 'export') setMessage('Talebiniz alındı.');
    } catch (cause) {
      setError(isAppError(cause) ? cause.safeMessage : 'Talep oluşturulamadı.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDeletion = async (input: DeleteAccountInput) => {
    if (!userId) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      const result = await authRepo.deleteAccount(input);
      if (!result.ok) {
        setDeleteError(result.error.safeMessage);
        return;
      }
      setDeleteOpen(false);
      setMessage('Hesap silme talebiniz alındı. Yetkili ekip kimlik doğrulaması sonrası talebi işleyecek.');
      setRequests(await listPrivacyRequests(userId));
    } finally {
      setDeleteLoading(false);
    }
  };

  if (!userId) {
    return <Screen><Header title="Gizlilik ve Verilerim" showBack onBack={() => safeBack(router, '/settings')} /><ErrorState message="Bu ekran için oturum açın." /></Screen>;
  }

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="privacy-screen">
      <Header title="Gizlilik ve Verilerim" showBack onBack={() => safeBack(router, '/settings')} />
      {loading ? <Card style={styles.card}><Skeleton height={80} /></Card> : loadError ? (
        <ErrorState message="Gizlilik verileri yüklenemedi." onRetry={() => { setLoading(true); setLoadError(false); setReloadKey((key) => key + 1); }} />
      ) : (
        <>
          <Card style={styles.card}>
            <Text variant="cardTitle">İsteğe bağlı izinler</Text>
            <Switch
              label="Analitik veriler"
              description="Kullanım iyileştirmesi için isteğe bağlı, varsayılan kapalı"
              value={preferences.analyticsOptIn}
              disabled={preferenceBusy}
              onValueChange={(value) => void toggle('analyticsOptIn', value)}
            />
            <Switch
              label="Tanıtım iletişimi"
              description="Kampanya ve etkinlik iletileri için isteğe bağlı"
              value={preferences.marketingOptIn}
              disabled={preferenceBusy}
              onValueChange={(value) => void toggle('marketingOptIn', value)}
            />
          </Card>
          <Card style={styles.card}>
            <Text variant="cardTitle">Veri talepleri</Text>
            <Button label="Verilerimi Dışa Aktar" variant="secondary" size="lg" fullWidth loading={busy} onPress={() => void runRequest('export')} />
            <Button label="Kişisel Veri Erişim Talebi" variant="secondary" size="lg" fullWidth loading={busy} onPress={() => void runRequest('access')} />
            <Button label="Hesap Silme Talebi" variant="danger" size="lg" fullWidth loading={busy} onPress={() => { setDeleteError(null); setDeleteOpen(true); }} />
            {Platform.OS === 'web' ? <Text variant="caption" tone="muted">Dışa aktarma tarayıcıda indirilir.</Text> : null}
            {error ? <Text variant="caption" tone="danger" accessibilityRole="alert">{error}</Text> : null}
            {message ? <Text variant="caption" tone="success">{message}</Text> : null}
          </Card>
          <Card style={styles.card}>
            <Text variant="cardTitle">Taleplerim</Text>
            {requests.length === 0 ? (
              <Text variant="body" tone="secondary">Henüz bir veri talebiniz yok.</Text>
            ) : requests.map((item, idx) => (
              <View key={item.id}>
                {idx > 0 ? <Divider /> : null}
                <View style={styles.row}>
                  <Text variant="body" style={styles.flex1}>{translateText(REQUEST_LABELS[item.requestType] ?? 'Diğer veri talebi', getLanguage())}</Text>
                  <Badge label={translateText(STATUS_LABELS[item.status] ?? 'Durum bilinmiyor', getLanguage())} tone={item.status === 'completed' ? 'success' : 'neutral'} />
                </View>
              </View>
            ))}
          </Card>
          <ManualDeletionRequestBlock testID="privacy-manual-deletion-channel" />
          <Text variant="caption" tone="muted">
            Aydınlatma metni ile açık rıza ayrı yönetilir; isteğe bağlı izinler varsayılan olarak kapalıdır.
          </Text>
        </>
      )}
      <DeleteAccountDialog
        visible={deleteOpen}
        loading={deleteLoading}
        errorMessage={deleteError}
        passwordRequired={session?.user.providers?.includes('email') ?? true}
        onConfirm={(input) => void confirmDeletion(input)}
        onCancel={() => setDeleteOpen(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.xs },
  flex1: { flex: 1, minWidth: 0 },
});
