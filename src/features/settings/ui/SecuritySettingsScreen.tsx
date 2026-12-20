import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { SPACING } from '@/design-system/tokens';
import { Badge, Card, Dialog, Divider, ErrorState, Header, ListRow, Screen, Text } from '@/design-system/primitives';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useContentRevealMotion } from '@/design-system/motion';
import { SettingsIconBadge } from './SettingsIconBadge';

export function SecuritySettingsScreen({ authRepo }: { readonly authRepo?: AuthRepository }) {
  const router = useRouter();
  const { session } = useAuthGate();
  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(),
    [authRepo, appServices],
  );
  const [othersOpen, setOthersOpen] = useState(false);
  const [othersBusy, setOthersBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const contentReveal = useContentRevealMotion();

  if (!session) {
    return (
      <Screen contentStyle={styles.container}>
        <Header title="Giriş ve Güvenlik" showBack onBack={() => safeBack(router, '/settings')} />
        <ErrorState message="Güvenlik ayarları için oturum açın." />
      </Screen>
    );
  }

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="settings-security-screen">
      <Animated.View style={contentReveal.animatedStyle}>
      <Header title="Giriş ve Güvenlik" subtitle="Hesap erişimi ve oturum güvenliği" showBack onBack={() => safeBack(router, '/settings')} />

      <Card style={styles.card}>
        <Text variant="cardTitle">Bağlı hesaplar</Text>
        <Text variant="bodySmall" tone="secondary">Bu hesapta etkin oturum açma yöntemleri</Text>
        <View style={styles.providerRow}>
          {(session?.user.providers && session.user.providers.length > 0 ? session.user.providers : ['email']).map((provider) => (
            <Badge
              key={provider}
              label={provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : provider === 'email' ? 'E-posta' : provider}
              tone="neutral"
            />
          ))}
        </View>
      </Card>

      <Card style={styles.listCard}>
        <ListRow
          title="E-posta Değiştir"
          subtitle="Doğrulama bağlantısı yeni adrese gönderilir"
          leading={<SettingsIconBadge name="mail-outline" />}
          onPress={() => router.push('/settings/email' as never)}
          testID="settings-change-email-row"
        />
        <Divider />
        <ListRow
          title="Parola Değiştir"
          subtitle="Mevcut parolanızı doğrulayarak güncelleyin"
          leading={<SettingsIconBadge name="key-outline" />}
          onPress={() => router.push('/settings/password' as never)}
          testID="settings-change-password-row"
        />
        <Divider />
        <ListRow
          title="İki Aşamalı Doğrulama"
          subtitle="Kimlik doğrulayıcı uygulamasıyla ek güvenlik"
          leading={<SettingsIconBadge name="shield-checkmark-outline" />}
          onPress={() => router.push('/settings/mfa' as never)}
          testID="settings-mfa-row"
        />
        <Divider />
        <ListRow
          title="Uygulama Kilidi"
          subtitle="Biyometrik doğrulama ve otomatik kilit süresi"
          leading={<SettingsIconBadge name="finger-print-outline" />}
          onPress={() => router.push('/settings/app-lock' as never)}
          testID="settings-app-lock-row"
        />
        <Divider />
        <ListRow
          title="Diğer Oturumlardan Çıkış"
          subtitle="Bu cihaz dışındaki tüm oturumları sonlandırır"
          leading={<SettingsIconBadge name="log-out-outline" tone="danger" />}
          onPress={() => setOthersOpen(true)}
          testID="settings-sign-out-others-row"
        />
      </Card>
      {message ? (
        <Text variant="caption" tone={message.startsWith('Diğer') ? 'success' : 'danger'}>
          {message}
        </Text>
      ) : null}

      <Dialog
        visible={othersOpen}
        title="Diğer Oturumlardan Çıkış"
        message="Bu hesaba bağlı diğer cihazlardaki oturumlar kapatılacak. Bu cihazdaki oturumunuz açık kalır."
        confirmLabel={othersBusy ? 'İşleniyor…' : 'Çıkış Yap'}
        cancelLabel="Vazgeç"
        destructive
        onConfirm={() => {
          if (othersBusy) return;
          setOthersBusy(true);
          void (async () => {
            const result = repo.signOutOthers ? await repo.signOutOthers() : { ok: false as const, error: { safeMessage: 'Bu sürümde desteklenmiyor.' } };
            setOthersBusy(false);
            setOthersOpen(false);
            setMessage(result.ok ? 'Diğer oturumlar kapatıldı.' : result.error.safeMessage);
          })();
        }}
        onCancel={() => setOthersOpen(false)}
      />
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.sm },
  listCard: { paddingVertical: SPACING.xs, gap: 0 },
  providerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
});
