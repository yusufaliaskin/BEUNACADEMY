import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { Button, Icon, Text } from '@/design-system/primitives';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useSafeBack } from '@/design-system/navigation/useSafeBack';
import { useTheme } from '@/providers/ThemeProvider';
import { useLanguage } from '@/localization/languageStore';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { AuthLayout, AuthNotice } from './AuthLayout';
import { TurnstileWidget } from '@/features/auth/components/TurnstileWidget';
import { useTurnstileCaptcha } from '@/features/auth/components/useTurnstileCaptcha';
import { TURNSTILE_MESSAGES } from '@/features/auth/components/TurnstileWidget.types';

const RESEND_COOLDOWN_SECONDS = 60;

/**
 * Email verification surface. Supabase's default template sends a confirmation link;
 * a numeric OTP flow stays hidden until the hosted Auth contract defines its template.
 */
export function VerifyEmailScreen({ email, authRepo }: { email: string; authRepo?: AuthRepository }) {
  const router = useRouter();
  const goBack = useSafeBack();
  const { colors } = useTheme();
  const language = useLanguage();
  const services = useOptionalAppServices();
  const repo = useMemo(
    () => authRepo ?? services?.auth ?? new SupabaseAuthRepository(),
    [authRepo, services],
  );
  const canResend = typeof repo.resendVerificationEmail === 'function';
  const captcha = useTurnstileCaptcha();
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const resendLock = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const resend = async () => {
    if (!repo.resendVerificationEmail || resendLock.current || busy || cooldown > 0) return;
    resendLock.current = true;
    setBusy(true);
    setFailed(false);
    setMessage(null);
    try {
      if (captcha.enabled && !captcha.token) {
        setFailed(true);
        setMessage(TURNSTILE_MESSAGES.required);
        return;
      }
      const result = captcha.token
        ? await repo.resendVerificationEmail(email, { captchaToken: captcha.token })
        : await repo.resendVerificationEmail(email);
      if (!result.ok) {
        // The challenge is single use: a failed attempt must solve a new one.
        captcha.reset();
        setFailed(true);
        setMessage(result.error.safeMessage);
        return;
      }
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setMessage('Doğrulama e-postası yeniden gönderildi.');
    } catch {
      captcha.reset();
      setFailed(true);
      setMessage('Doğrulama e-postası gönderilemedi. Lütfen tekrar deneyin.');
    } finally {
      resendLock.current = false;
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      testID="verify-email-screen"
      title="E-postanı Doğrula"
      showBack
      onBack={goBack}
    >
      <View
        style={[
          styles.infoCard,
          { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle },
        ]}
      >
        <View style={[styles.iconBadge, { backgroundColor: colors.brand.soft }]}>
          <Icon name="mail-outline" size={24} color={colors.brand.primary} />
        </View>
        <Text variant="body" tone="secondary" align="center">
          {language === 'en'
            ? `Tap the verification link sent to ${email || 'your email address'} to complete registration. When the link opens, the app will securely establish your session.`
            : `Kayıt işlemini tamamlamak için ${email || 'e-posta adresinize'} gönderilen doğrulama bağlantısına dokunun. Bağlantı açıldığında uygulama oturumu güvenli şekilde kuracaktır.`}
        </Text>
      </View>

      {message ? (
          <AuthNotice
            tone={failed ? 'danger' : 'success'}
            message={message}
            testID="verify-message"
          />
      ) : null}

      {canResend && captcha.enabled ? (
        <TurnstileWidget
          action="register"
          siteKey={captcha.siteKey}
          resetKey={captcha.resetKey}
          error={captcha.error}
          onToken={captcha.handleToken}
          onExpire={captcha.handleExpire}
          onError={captcha.handleError}
          testID="verify-email-turnstile"
        />
      ) : null}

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
        <Text variant="caption" tone="secondary" align="center" testID="verify-local-note">
          Doğrulama e-postasını gelen kutunuzda bulamazsanız spam klasörünü kontrol edin.
        </Text>
      )}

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
  infoCard: {
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.lg,
    borderRadius: RADIUS.card,
    borderWidth: BORDER_WIDTH.thin,
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
