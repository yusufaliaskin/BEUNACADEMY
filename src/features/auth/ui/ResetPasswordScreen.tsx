import React, { useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View, type TextInputInstance } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useResetPassword, useSignOut } from '@/features/auth/hooks/useAuth';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { clearPendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { authCallbackUrl } from '@/services/auth/pkce';
import { AuthLayout, AuthNotice } from './AuthLayout';
import { TurnstileWidget } from '@/features/auth/components/TurnstileWidget';
import { useTurnstileCaptcha } from '@/features/auth/components/useTurnstileCaptcha';
import { TURNSTILE_MESSAGES } from '@/features/auth/components/TurnstileWidget.types';
import {
  Button,
  CodeInput,
  PasswordField,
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
  readonly instructorInvite?: boolean;
}

export function ResetPasswordScreen({ authRepo, linkRecovery = false, instructorInvite = false }: ResetPasswordScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const appServices = useOptionalAppServices();
  const repo = useMemo<AuthRepository>(
    () => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(),
    [authRepo, appServices],
  );
  const resetMutation = useResetPassword(repo);
  const signOutMutation = useSignOut(repo);
  const captcha = useTurnstileCaptcha();
  const { signOutLocal } = useAuthGate();
  const supportsCodeRecovery =
    typeof repo.beginPasswordRecovery === 'function' && typeof repo.completePasswordRecovery === 'function';

  const [step, setStep] = useState<RecoveryStep>(linkRecovery ? 'complete' : 'request');
  const [passwordUpdated, setPasswordUpdated] = useState(false);
  const [invitePending, setInvitePending] = useState(false);
  const [email, setEmail] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitLockRef = useRef(false);
  const confirmPasswordRef = useRef<TextInputInstance>(null);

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
    if (captcha.enabled && !captcha.token) {
      setErrorMsg(TURNSTILE_MESSAGES.required);
      return;
    }

    submitLockRef.current = true;
    try {
      await resetMutation.mutateAsync({
        email: trimmedEmail,
        redirectUrl: resetRedirectUrl(),
        ...(captcha.token ? { captchaToken: captcha.token } : {}),
      });
      setNotice(
        'Sıfırlama bağlantısı gönderildi. Gelen kutunuzu kontrol edin; ' +
        'birkaç dakika görünmezse gereksiz (spam) klasörünü de kontrol edin.',
      );
    } catch (error) {
      // The challenge is single use: a failed attempt must solve a new one.
      captcha.reset();
      setErrorMsg(
        safeMessage(
          error,
          'Parola sıfırlama isteği gönderilemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.',
        ),
      );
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
    // The code-recovery branch is a recovery request like any other: it must not
    // become a silent exemption from the challenge once an implementation lands.
    if (captcha.enabled && !captcha.token) {
      setErrorMsg(TURNSTILE_MESSAGES.required);
      return;
    }

    submitLockRef.current = true;
    setPending(true);
    try {
      const result = captcha.token
        ? await repo.beginPasswordRecovery(trimmedEmail, { captchaToken: captcha.token })
        : await repo.beginPasswordRecovery(trimmedEmail);
      if (!result.ok) {
            if (instructorInvite && result.error.causeCode === 'INVITE_PASSWORD_SET') {
              setInvitePending(true);
              setPasswordUpdated(true);
              setNewPassword('');
              setConfirmPassword('');
            }
        setErrorMsg(result.error.safeMessage);
        return;
      }
      if (result.data.delivery === 'development' && result.data.code) {
        setDevCode(result.data.code);
        setStep('complete');
        return;
      }
      setNotice('Kurtarma e-postası şu anda gönderilemiyor. İnternet bağlantınızı kontrol edin ve birkaç dakika sonra tekrar deneyin.');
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
            ? instructorInvite ? await repo.updatePassword(newPassword, { acceptInstructorInvite: true })
              : await repo.updatePassword(newPassword)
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
      if (invitePending) {
        router.replace('/(auth)/login');
        return;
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
    <AuthNotice tone={tone} message={text} />
  );

  return (
    <AuthLayout
      testID="reset-password-screen"
      logoTestID="reset-password-logo"
      title={instructorInvite ? step === 'done' ? 'Davet Kabul Edildi' : 'Eğitmen Hesabını Etkinleştir'
        : step === 'done' ? 'Parola Güncellendi' : 'Parolamı Sıfırla'}
      showBack={!linkRecovery}
      onBack={() => safeBack(router, '/(auth)/login')}
    >
      {step === 'done' ? (
        <>
          <Text variant="body" tone="secondary" align="center">
            Yeni parolanızla giriş yapabilirsiniz.
          </Text>
          {noticeBox('success', instructorInvite ? 'Eğitmen hesabınız etkinleştirildi.' : 'Parola sıfırlama tamamlandı.')}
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
          <Text variant="body" tone="secondary" align="center">
            {step === 'complete'
              ? linkRecovery
                ? passwordUpdated ? 'Parolanız güncellendi. Kurtarma oturumunu kapatın.' : 'Yeni parolanızı girin.'
                : 'Kurtarma kodunu ve yeni parolanızı girin. Kod 15 dakika geçerlidir ve tek kullanımlıktır.'
              : supportsCodeRecovery
                ? 'Kayıtlı e-posta adresinizi girin; size tek kullanımlık bir kurtarma kodu gönderilir. Kod 15 dakika geçerlidir.'
                : 'Kayıtlı e-posta adresinizi girin. Hesabınıza sıfırlama bağlantısı içeren bir e-posta gönderilir; bağlantıya tıklayarak yeni parolanızı belirleyin.'}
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
            reserveMessageSpace
          /> : null}

          {captcha.enabled && step === 'request' ? (
            <TurnstileWidget
              action="reset_password"
              siteKey={captcha.siteKey}
              resetKey={captcha.resetKey}
              error={captcha.error}
              onToken={captcha.handleToken}
              onExpire={captcha.handleExpire}
              onError={captcha.handleError}
              testID="reset-password-turnstile"
            />
          ) : null}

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
                    Doğrulama kodunuz:
                  </Text>
                  <Text variant="cardTitle" tabular testID="reset-password-dev-code">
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
                helperText="Size iletilen 8 karakterlik tek kullanımlık kod."
                reserveMessageSpace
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
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => confirmPasswordRef.current?.focus()}
                reserveMessageSpace
              />
              <PasswordField
                label="Yeni parola (tekrar)"
                inputRef={confirmPasswordRef}
                accessibilityLabel="Yeni parola tekrarı"
                placeholder="Parolayı yeniden girin"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="done"
                onSubmitEditing={handleSubmit}
                reserveMessageSpace
              />
            </>
          ) : null}

          {errorMsg ? noticeBox('danger', errorMsg) : null}
          {notice ? noticeBox('success', notice) : null}

          {notice && step === 'request' && !supportsCodeRecovery ? (
            <Button
              label="Bağlantıyı tekrar gönder"
              variant="secondary"
              size="md"
              fullWidth
              disabled={resetMutation.isPending}
              onPress={() => { setNotice(null); void handleRequestLink(); }}
              testID="reset-password-resend"
            />
          ) : null}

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

          {!linkRecovery ? (
            <Button
              label="Giriş ekranına dön"
              variant="ghost"
              size="md"
              fullWidth
              onPress={() => router.replace('/(auth)/login')}
              testID="reset-password-login-link"
            />
          ) : null}
        </>
      )}
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  noticeBox: {
    borderWidth: 1,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
});
