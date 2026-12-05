import React, { useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useResetPassword, useSignOut } from '@/features/auth/hooks/useAuth';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { clearPendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { authCallbackUrl } from '@/services/auth/pkce';
import {
  BrandLogo,
  Button,
  Card,
  CodeInput,
  Header,
  PasswordField,
  SafeKeyboardContainer,
  Screen,
  Text,
  TextField,
} from '@/design-system/primitives';

function resetRedirectUrl(): string {
  // Supabase recovery links land on an allowlisted callback: the current web origin
  // in a browser, the app-device scheme elsewhere.
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/callback`;
  }
  return authCallbackUrl();
}

type RecoveryStep = 'request' | 'complete' | 'done';

export interface ResetPasswordScreenProps {
  readonly authRepo?: AuthRepository;
  readonly linkRecovery?: boolean;
}

export function ResetPasswordScreen({ authRepo, linkRecovery = false }: ResetPasswordScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const appServices = useOptionalAppServices();
  const repo = useMemo<AuthRepository>(
    () => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(),
    [authRepo, appServices],
  );
  const resetMutation = useResetPassword(repo);
  const signOutMutation = useSignOut(repo);
  const { signOutLocal } = useAuthGate();
  const supportsCodeRecovery =
    typeof repo.beginPasswordRecovery === 'function' && typeof repo.completePasswordRecovery === 'function';

  const [step, setStep] = useState<RecoveryStep>(linkRecovery ? 'complete' : 'request');
  const [passwordUpdated, setPasswordUpdated] = useState(false);
  const [email, setEmail] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitLockRef = useRef(false);

  const safeMessage = (error: unknown, fallback: string): string =>
    error && typeof error === 'object' && 'safeMessage' in error
      ? String((error as { safeMessage: string }).safeMessage)
      : fallback;

  const handleRequestLink = async () => {
    if (submitLockRef.current || resetMutation.isPending) return;
    setErrorMsg(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg('Lütfen e-posta adresinizi girin.');
      return;
    }

    submitLockRef.current = true;
    try {
      await resetMutation.mutateAsync({ email: trimmedEmail, redirectUrl: resetRedirectUrl() });
      setNotice('Eğer adres sistemde kayıtlıysa parola sıfırlama bağlantısı gönderildi.');
    } catch (error) {
      setErrorMsg(safeMessage(error, 'Parola sıfırlama isteği gönderilemedi.'));
    } finally {
      submitLockRef.current = false;
    }
  };

  const handleStartCodeRecovery = async () => {
    if (submitLockRef.current || pending || !repo.beginPasswordRecovery) return;
    setErrorMsg(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg('Lütfen e-posta adresinizi girin.');
      return;
    }

    submitLockRef.current = true;
    setPending(true);
    try {
      const result = await repo.beginPasswordRecovery(trimmedEmail);
      if (!result.ok) {
        setErrorMsg(result.error.safeMessage);
        return;
      }
      if (result.data.delivery === 'development' && result.data.code) {
        setDevCode(result.data.code);
        setStep('complete');
        return;
      }
      setNotice(
        'Bu yerel geliştirme ortamında e-posta teslimi yapılandırılmadığı için kurtarma kodu gönderilemedi.',
      );
    } finally {
      setPending(false);
      submitLockRef.current = false;
    }
  };

  const handleCompleteRecovery = async () => {
    if (submitLockRef.current || pending || (!linkRecovery && !repo.completePasswordRecovery)) return;
    setErrorMsg(null);

    const trimmedCode = code.trim();
    if (!linkRecovery && !trimmedCode) {
      setErrorMsg('Lütfen kurtarma kodunu girin.');
      return;
    }
    if (!passwordUpdated && newPassword.length < 8) {
      setErrorMsg('Yeni parola en az 8 karakter olmalı.');
      return;
    }
    if (!passwordUpdated && newPassword !== confirmPassword) {
      setErrorMsg('Parolalar eşleşmiyor.');
      return;
    }

    submitLockRef.current = true;
    setPending(true);
    try {
      if (!passwordUpdated) {
        const result = linkRecovery
          ? await repo.updatePassword(newPassword)
          : await repo.completePasswordRecovery!({ email: email.trim(), code: trimmedCode, newPassword });
        if (!result.ok) {
          setErrorMsg(result.error.safeMessage);
          return;
        }
        setPasswordUpdated(true);
        setNewPassword('');
        setConfirmPassword('');
      }
      if (linkRecovery) {
        await signOutMutation.mutateAsync(undefined);
        if (appServices) await appServices.transitionAccount(null);
        clearPendingProtectedPath();
        signOutLocal();
      }
      setStep('done');
    } catch (error) {
      setErrorMsg(safeMessage(error, 'Parola sıfırlama işlemi tamamlanamadı.'));
    } finally {
      setPending(false);
      submitLockRef.current = false;
    }
  };

  const handleSubmit = () => {
    if (step === 'request') {
      void (supportsCodeRecovery ? handleStartCodeRecovery() : handleRequestLink());
      return;
    }
    if (step === 'complete') void handleCompleteRecovery();
  };

  const noticeBox = (tone: 'danger' | 'success', text: string) => (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.noticeBox,
        {
          backgroundColor: tone === 'danger' ? colors.dangerSubtle : colors.successSubtle,
          borderColor: tone === 'danger' ? colors.danger : colors.success,
          borderRadius: RADIUS.md,
        },
      ]}
    >
      <Text variant="caption" tone={tone}>
        {text}
      </Text>
    </View>
  );

  return (
    <SafeKeyboardContainer>
      <Screen scroll maxWidth="auth" contentStyle={styles.container} testID="reset-password-screen">
        <View style={styles.logoStage}>
          <BrandLogo size={64} testID="reset-password-logo" />
        </View>
        <Header title="Parolamı Sıfırla" showBack={!linkRecovery} onBack={() => router.back()} />

        <Card style={styles.card}>
          {step === 'done' ? (
            <>
              <Text variant="body" tone="secondary">
                Parolanız güncellendi. Yeni parolanızla giriş yapabilirsiniz.
              </Text>
              {noticeBox('success', 'Parola sıfırlama tamamlandı.')}
              <Button
                label="Girişe Dön"
                variant="primary"
                size="lg"
                fullWidth
                onPress={() => router.replace('/(auth)/login')}
                testID="reset-password-back-to-login"
              />
            </>
          ) : (
            <>
              <Text variant="body" tone="secondary">
                {step === 'complete'
                  ? linkRecovery
                    ? passwordUpdated ? 'Parolanız güncellendi. Kurtarma oturumunu kapatın.' : 'Yeni parolanızı girin.'
                    : 'Kurtarma kodunu ve yeni parolanızı girin. Kod 15 dakika geçerlidir ve tek kullanımlıktır.'
                  : supportsCodeRecovery
                    ? 'Kayıtlı e-posta adresinizi girin. Yerel geliştirme ortamında tek kullanımlık bir kurtarma kodu oluşturulur.'
                    : 'Kayıtlı e-posta adresinizi girin. Uygun hesaplar için sıfırlama bağlantısı gönderilecektir.'}
              </Text>

              {!linkRecovery ? <TextField
                label="E-posta"
                accessibilityLabel="E-posta"
                placeholder="ornek@beun.edu.tr"
                value={email}
                onChangeText={setEmail}
                editable={step === 'request'}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
              /> : null}

              {step === 'complete' && !passwordUpdated ? (
                <>
                  {devCode ? (
                    <View
                      accessibilityLiveRegion="polite"
                      style={[
                        styles.noticeBox,
                        { backgroundColor: colors.accent.subtle, borderColor: colors.accent.primary, borderRadius: RADIUS.md },
                      ]}
                    >
                      <Text variant="caption" tone="secondary">
                        Geliştirme kodu (yerel ortamda e-posta teslimi yok):
                      </Text>
                      <Text variant="cardTitle" testID="reset-password-dev-code">
                        {devCode}
                      </Text>
                    </View>
                  ) : null}
                  {!linkRecovery ? <CodeInput
                    length={8}
                    columns={4}
                    value={code}
                    onChangeText={setCode}
                    label="Kurtarma kodu"
                    helperText="E-postanıza gelen 8 karakterlik tek kullanımlık kod."
                    testID="reset-password-code-input"
                  /> : null}
                  <PasswordField
                    label="Yeni parola"
                    accessibilityLabel="Yeni parola"
                    placeholder="En az 8 karakter"
                    value={newPassword}
                    onChangeText={setNewPassword}
                    autoComplete="new-password"
                    textContentType="newPassword"
                  />
                  <PasswordField
                    label="Yeni parola (tekrar)"
                    accessibilityLabel="Yeni parola tekrarı"
                    placeholder="Parolayı yeniden girin"
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    autoComplete="new-password"
                    textContentType="newPassword"
                  />
                </>
              ) : null}

              {errorMsg ? noticeBox('danger', errorMsg) : null}
              {notice ? noticeBox('success', notice) : null}

              <Button
                label={
                  step === 'complete'
                    ? passwordUpdated ? 'Oturumu Kapat' : 'Parolayı Güncelle'
                    : supportsCodeRecovery
                      ? 'Kurtarma Kodu Oluştur'
                      : 'Sıfırlama Bağlantısı Gönder'
                }
                variant="primary"
                size="lg"
                fullWidth
                loading={pending || resetMutation.isPending}
                disabled={pending || resetMutation.isPending}
                onPress={handleSubmit}
                testID="reset-password-submit"
              />
            </>
          )}
        </Card>

        {step !== 'done' && !linkRecovery ? (
          <Button
            label="Giriş ekranına dön"
            variant="ghost"
            size="md"
            fullWidth
            onPress={() => router.replace('/(auth)/login')}
            testID="reset-password-login-link"
          />
        ) : null}
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  logoStage: { alignItems: 'center', paddingTop: SPACING.sm },
  container: {
    gap: SPACING.lg,
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: SPACING.xxl,
  },
  card: {
    gap: SPACING.md,
  },
  noticeBox: {
    borderWidth: 1,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
});
