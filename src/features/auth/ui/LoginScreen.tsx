import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type TextInputInstance } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { AuthProviderId } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useSignIn } from '@/features/auth/hooks/useAuth';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { publishAuthenticatedSession, useAuthGate } from '@/providers/AuthGateContext';
import { consumePendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { resolveWorkspaceRoute } from '@/features/auth/domain/permissions';
import { useTheme } from '@/providers/ThemeProvider';
import { markOnboardingCompleted } from '@/features/onboarding/onboardingStorage';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { SocialAuthButtons } from './SocialAuthButtons';
import { AuthLayout, AuthNotice } from './AuthLayout';
import { TurnstileWidget } from '@/features/auth/components/TurnstileWidget';
import { useTurnstileCaptcha } from '@/features/auth/components/useTurnstileCaptcha';
import { TURNSTILE_MESSAGES } from '@/features/auth/components/TurnstileWidget.types';
import {
  BottomSheet,
  Button,
  CodeInput,
  Icon,
  PasswordField,
  Text,
  TextField,
} from '@/design-system/primitives';

export interface LoginScreenProps {
  readonly authRepo?: AuthRepository;
}

export function LoginScreen({ authRepo }: LoginScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const { setSessionState, setAuthState, setRestoreError } = useAuthGate();
  const appServices = useOptionalAppServices();
  const repo = useMemo(() => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(), [authRepo, appServices]);
  const signInMutation = useSignIn(repo);
  const captcha = useTurnstileCaptcha();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [providerPending, setProviderPending] = useState<AuthProviderId | null>(null);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const submitLockRef = useRef(false);
  const passwordInputRef = useRef<TextInputInstance>(null);
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const isSigningIn = submitting || signInMutation.isPending;
  const isFormIncomplete = !email.trim() || !password;
  const listProviders = repo.signInWithProvider
    ? repo.listSignInProviders?.bind(repo) : undefined;
  const providerQuery = useQuery({
    queryKey: ['auth', 'sign-in-providers'],
    queryFn: listProviders ? async ({ signal }) => {
      const result = await listProviders(signal);
      if (!result.ok) throw result.error;
      return result.data;
    } : skipToken,
    retry: false,
    staleTime: 60_000,
  });
  const providers = listProviders ? providerQuery.data : undefined;

  const destinationAfterAuth = async (sessionRole?: 'user' | 'instructor' | 'admin') => {
    const pending = consumePendingProtectedPath();
    if (pending) return pending as Href;
    let role = sessionRole;
    let needsProfileCompletion = false;
    if (appServices) {
      const profile = await appServices.profile.getProfile().catch(() => null);
      if (profile?.ok) {
        role = profile.data.role;
        needsProfileCompletion =
          profile.data.firstName !== undefined &&
          (!profile.data.firstName?.trim() || !profile.data.lastName?.trim());
      }
    }
    if (needsProfileCompletion) return '/profile/complete-name' as Href;
    return resolveWorkspaceRoute(role) as Href;
  };

  const handleProviderSignIn = async (provider: AuthProviderId) => {
    if (providerPending || isSigningIn || !repo.signInWithProvider) return;
    setFormError(null);
    setProviderPending(provider);
    setAuthState('AUTHENTICATING');
    try {
      const result = await repo.signInWithProvider(provider);
      if (!result.ok) {
        setAuthState('UNAUTHENTICATED');
        if (isMountedRef.current) {
          setFormError(result.error.safeMessage);
          setProviderPending(null);
        }
        return;
      }
      if (result.data) {
        await publishAuthenticatedSession(
          result.data,
          setSessionState,
          setRestoreError,
          appServices ? (accountId) => appServices.transitionAccount(accountId) : undefined,
        );
        void markOnboardingCompleted();
        if (isMountedRef.current) setProviderPending(null);
        router.replace(await destinationAfterAuth(result.data.role));
        return;
      }
      // Web: the browser navigates to the provider; pending stays until unmount.
    } catch (error) {
      setAuthState('UNAUTHENTICATED');
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Sosyal giriş başlatılamadı.';
      if (isMountedRef.current) {
        setFormError(safeMessage);
        setProviderPending(null);
      }
    }
  };

  const handleSignIn = async () => {
    if (submitLockRef.current || submitting || signInMutation.isPending) return;
    setFormError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setFormError('E-posta ve parola alanları zorunludur.');
      return;
    }
    if (captcha.enabled && !captcha.token) {
      setFormError(TURNSTILE_MESSAGES.required);
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setAuthState('AUTHENTICATING');
    try {
      const session = await signInMutation.mutateAsync({
        email: trimmedEmail,
        password,
        ...(captcha.token ? { captchaToken: captcha.token } : {}),
      });
      if (repo.getPendingMfa) {
        let mfa: Awaited<ReturnType<NonNullable<AuthRepository['getPendingMfa']>>> | null = null;
        try {
          mfa = await repo.getPendingMfa();
        } catch (mfaErr) {
          await repo.signOut?.().catch(() => undefined);
          setAuthState('UNAUTHENTICATED');
          const safeMsg =
            mfaErr && typeof mfaErr === 'object' && 'safeMessage' in mfaErr
              ? String((mfaErr as { safeMessage: string }).safeMessage)
              : 'İki adımlı doğrulama durumu kontrol edilemedi. Lütfen tekrar giriş yapın.';
          if (isMountedRef.current) setFormError(safeMsg);
          return;
        }
        if (!mfa.ok) {
          await repo.signOut?.().catch(() => undefined);
          setAuthState('UNAUTHENTICATED');
          if (isMountedRef.current) {
            setFormError(mfa.error.safeMessage || 'İki adımlı doğrulama durumu kontrol edilemedi. Lütfen tekrar giriş yapın.');
          }
          return;
        }
        if (mfa.data) {
          // The sign-in request already consumed the challenge token; a fresh
          // challenge is issued for the next step.
          captcha.reset();
          if (isMountedRef.current) {
            setMfaFactorId(mfa.data.factorId);
            setMfaCode('');
            setMfaError(null);
          }
          return;
        }
      }
      await publishAuthenticatedSession(
        session,
        setSessionState,
        setRestoreError,
        appServices ? (accountId) => appServices.transitionAccount(accountId) : undefined,
      );
      void markOnboardingCompleted();
      router.replace(await destinationAfterAuth(session.role));
    } catch (error) {
      setAuthState('UNAUTHENTICATED');
      // The challenge is single use: a failed attempt must solve a new one.
      captcha.reset();
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Giriş yapılamadı. Lütfen bilgilerinizi kontrol edin.';
      if (isMountedRef.current) {
        setFormError(safeMessage);
      }
    } finally {
      submitLockRef.current = false;
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const handleMfaVerify = async () => {
    if (!mfaFactorId || mfaBusy || !repo.verifyMfaCode) return;
    setMfaBusy(true);
    setMfaError(null);
    try {
      const result = await repo.verifyMfaCode(mfaCode);
      if (!result.ok) {
        if (isMountedRef.current) setMfaError(result.error.safeMessage);
        return;
      }
      if (isMountedRef.current) setMfaFactorId(null);
      await publishAuthenticatedSession(
        result.data,
        setSessionState,
        setRestoreError,
        appServices ? (accountId) => appServices.transitionAccount(accountId) : undefined,
      );
      void markOnboardingCompleted();
      router.replace(await destinationAfterAuth(result.data.role));
    } catch (error) {
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Doğrulama tamamlanamadı. Lütfen tekrar deneyin.';
      if (isMountedRef.current) setMfaError(safeMessage);
    } finally {
      if (isMountedRef.current) setMfaBusy(false);
    }
  };

  const handleMfaCancel = async () => {
    setMfaFactorId(null);
    setMfaCode('');
    setMfaError(null);
    setAuthState('UNAUTHENTICATED');
    await repo.signOut().catch(() => undefined);
  };

  return (
    <>
      <AuthLayout testID="login-screen" logoTestID="login-brand-logo" title="Giriş Yap">
        <TextField
          label="E-posta"
          accessibilityLabel="E-posta"
          placeholder="ornek@beun.edu.tr"
          value={email}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => passwordInputRef.current?.focus()}
          onChangeText={(value) => {
            setEmail(value);
            setFormError(null);
          }}
        />

        <PasswordField
          inputRef={passwordInputRef}
          label="Parola"
          accessibilityLabel="Parola"
          placeholder="Parolanızı girin"
          value={password}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="done"
          onChangeText={(value) => {
            setPassword(value);
            setFormError(null);
          }}
          onSubmitEditing={() => void handleSignIn()}
        />

        <View style={styles.forgotRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Şifremi unuttum"
            hitSlop={8}
            onPress={() => router.push('/(auth)/reset-password')}
            style={({ pressed }) => [styles.inlineLink, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Text variant="label" tone="accent">
              Şifremi unuttum
            </Text>
          </Pressable>
        </View>

        {captcha.enabled ? (
          <TurnstileWidget
            action="login"
            siteKey={captcha.siteKey}
            resetKey={captcha.resetKey}
            error={captcha.error}
            onToken={captcha.handleToken}
            onExpire={captcha.handleExpire}
            onError={captcha.handleError}
            testID="login-turnstile"
          />
        ) : null}

        {formError ? <AuthNotice message={formError} /> : null}

        <Button
          label="Giriş Yap"
          variant="primary"
          size="lg"
          fullWidth
          loading={isSigningIn}
          disabled={isFormIncomplete || isSigningIn}
          onPress={() => void handleSignIn()}
        />

        <SocialAuthButtons
          enabledProviders={providers}
          pendingProvider={providerPending}
          disabled={isSigningIn}
          onProviderPress={(provider) => void handleProviderSignIn(provider)}
          testIDPrefix="login-provider"
        />

        <View style={styles.footerLinks}>
          <Text variant="body" tone="secondary">
            Hesabınız yok mu?
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hesap oluştur"
            hitSlop={8}
            onPress={() => router.push('/(auth)/register')}
            style={({ pressed }) => [styles.inlineLink, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Text variant="label" tone="accent">
              Hesap oluştur
            </Text>
          </Pressable>
        </View>

      </AuthLayout>

      <BottomSheet
        visible={Boolean(mfaFactorId)}
        title="İki Aşamalı Doğrulama"
        onClose={() => void handleMfaCancel()}
        testID="login-mfa-modal"
      >
        <View style={[styles.mfaIconBadge, { backgroundColor: colors.brand.soft }]}>
          <Icon name="shield-checkmark-outline" size={24} color={colors.brand.primary} />
        </View>
        <Text variant="body" tone="secondary" align="center">
          Kimlik doğrulayıcı uygulamanızdaki 6 haneli kodu girin.
        </Text>
        <CodeInput
          length={6}
          label="Doğrulama kodu"
          value={mfaCode}
          onChangeText={setMfaCode}
          error={mfaError}
          reserveMessageSpace
          testID="login-mfa-code-input"
        />
        <Button
          label="Doğrula"
          variant="primary"
          size="lg"
          fullWidth
          loading={mfaBusy}
          disabled={mfaBusy || mfaCode.trim().length < 6}
          onPress={() => void handleMfaVerify()}
        />
        <Button label="Vazgeç" variant="ghost" size="md" fullWidth onPress={() => void handleMfaCancel()} />
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  forgotRow: {
    alignItems: 'flex-end',
    marginTop: -SPACING.xs,
  },
  inlineLink: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  footerLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    marginTop: SPACING.xs,
  },
  mfaIconBadge: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.pill,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
