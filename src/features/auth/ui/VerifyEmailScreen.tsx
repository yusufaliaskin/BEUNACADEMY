import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { Button, Icon, Text } from '@/design-system/primitives';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useLanguage } from '@/localization/languageStore';
import { AuthLayout } from './AuthLayout';

const RESEND_COOLDOWN_SECONDS = 60;

/**
 * Email verification surface. Supabase's default template sends a confirmation link;
 * a numeric OTP flow stays hidden until the hosted Auth contract defines its template.
 */
export function VerifyEmailScreen({ email, authRepo }: { email: string; authRepo?: AuthRepository }) {
  const router = useRouter();
  const language = useLanguage();
  const services = useOptionalAppServices();
  const repo = useMemo(
    () => authRepo ?? services?.auth ?? new SupabaseAuthRepository(),
    [authRepo, services],
  );
  const canResend = typeof repo.resendVerificationEmail === 'function';
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const resend = async () => {
    if (!repo.resendVerificationEmail || busy || cooldown > 0) return;
    setBusy(true);
    setFailed(false);
    setMessage(null);
    try {
      const result = await repo.resendVerificationEmail(email);
      if (!result.ok) {
        setFailed(true);
        setMessage(result.error.safeMessage);
        return;
      }
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setMessage('Doğrulama e-postası yeniden gönderildi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      testID="verify-email-screen"
      title="E-postanı Doğrula"
      showBack
      onBack={() => router.back()}
    >
      <View style={styles.iconRow}>
        <Icon name="mail-outline" size={26} tone="accent" />
      </View>
      <Text variant="body" tone="secondary">
        {language === 'en'
          ? `Tap the verification link sent to ${email || 'your email address'} to complete registration. When the link opens, the app will securely establish your session.`
          : `Kayıt işlemini tamamlamak için ${email || 'e-posta adresinize'} gönderilen doğrulama bağlantısına dokunun. Bağlantı açıldığında uygulama oturumu güvenli şekilde kuracaktır.`}
      </Text>
      {canResend ? (
        <Button
          label={cooldown > 0 ? `Tekrar gönder (${cooldown} sn)` : busy ? 'Gönderiliyor…' : 'E-postayı tekrar gönder'}
          variant="secondary"
          size="md"
          fullWidth
          loading={busy}
          disabled={cooldown > 0 || busy}
          onPress={() => void resend()}
          testID="verify-resend-btn"
        />
      ) : (
        <Text variant="caption" tone="secondary" testID="verify-local-note">
          Doğrulama e-postasını gelen kutunuzda bulamazsanız spam klasörünü kontrol edin.
        </Text>
      )}
      {message ? (
        <Text variant="caption" tone={failed ? 'danger' : 'success'} testID="verify-message">
          {message}
        </Text>
      ) : null}
      <Button
        label="Giriş ekranına dön"
        variant="primary"
        size="lg"
        fullWidth
        onPress={() => router.replace('/(auth)/login')}
        testID="verify-back-to-login"
      />
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  iconRow: { alignItems: 'flex-start' },
});
