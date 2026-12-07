import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { AuthProviderId } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useSignIn } from '@/features/auth/hooks/useAuth';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { publishAuthenticatedSession, useAuthGate } from '@/providers/AuthGateContext';
import { consumePendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { useTheme } from '@/providers/ThemeProvider';
import { markOnboardingCompleted } from '@/features/onboarding/onboardingStorage';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { SocialAuthButtons } from './SocialAuthButtons';
import { AuthLayout, AuthNotice } from './AuthLayout';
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
  const { setSessionState, setRestoreError } = useAuthGate();
  const appServices = useOptionalAppServices();
  const repo = useMemo(() => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(), [authRepo, appServices]);
  const signInMutation = useSignIn(repo);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [providerPending, setProviderPending] = useState<AuthProviderId | null>(null);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const submitLockRef = useRef(false);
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

  const handleProviderSignIn = async (provider: AuthProviderId) => {
    if (providerPending || !repo.signInWithProvider) return;
    setFormError(null);
    setProviderPending(provider);
    try {
      const result = await repo.signInWithProvider(provider);
      if (!result.ok) {
        setFormError(result.error.safeMessage);
        setProviderPending(null);
        return;
      }
      if (result.data) {
        await publishAuthenticatedSession(
          result.data,
          setSessionState,
          setRestoreError,
          appServices ? (accountId) => appServices.transitionAccount(accountId) : undefined,
        );
        router.replace((consumePendingProtectedPath() ?? '/(tabs)/home') as Href);
        return;
      }
      // Web: the browser navigates to the provider; pending stays until unmount.
    } catch (error) {
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Sosyal giriş başlatılamadı.';
      setFormError(safeMessage);
      setProviderPending(null);
    }
  };

  const handleSignIn = async () => {
    if (submitLockRef.current || signInMutation.isPending) return;
    setFormError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setFormError('E-posta ve parola alanları zorunludur.');
      return;
    }

    submitLockRef.current = true;
    try {
      const session = await signInMutation.mutateAsync({
        email: trimmedEmail,
        password,
      });
      const mfa = repo.getPendingMfa ? await repo.getPendingMfa() : null;
      if (mfa?.ok && mfa.data) {
        setMfaFactorId(mfa.data.factorId);
        setMfaCode('');
        setMfaError(null);
        return;
      }
      await publishAuthenticatedSession(
        session,
        setSessionState,
        setRestoreError,
        appServices ? (accountId) => appServices.transitionAccount(accountId) : undefined,
      );
      router.replace((consumePendingProtectedPath() ?? '/(tabs)/home') as Href);
    } catch (error) {
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Giriş yapılamadı. Lütfen bilgilerinizi kontrol edin.';
      setFormError(safeMessage);
    } finally {
      submitLockRef.current = false;
    }
  };

  const handleMfaVerify = async () => {
    if (!mfaFactorId || mfaBusy || !repo.verifyMfaCode) return;
    setMfaBusy(true);
    setMfaError(null);
    try {
      const result = await repo.verifyMfaCode(mfaCode);
      if (!result.ok) {
        setMfaError(result.error.safeMessage);
        return;
      }
      setMfaFactorId(null);
      await publishAuthenticatedSession(
        result.data,
        setSessionState,
        setRestoreError,
        appServices ? (accountId) => appServices.transitionAccount(accountId) : undefined,
      );
      router.replace((consumePendingProtectedPath() ?? '/(tabs)/home') as Href);
    } finally {
      setMfaBusy(false);
    }
  };

  const handleMfaCancel = async () => {
    setMfaFactorId(null);
    setMfaCode('');
    setMfaError(null);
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
          onChangeText={(value) => {
            setEmail(value);
            setFormError(null);
          }}
        />

        <PasswordField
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

        {formError ? <AuthNotice message={formError} /> : null}

        <Button
          label="Giriş Yap"
          variant="primary"
          size="lg"
          fullWidth
          loading={signInMutation.isPending}
          disabled={isFormIncomplete || signInMutation.isPending}
          onPress={() => void handleSignIn()}
        />

        <SocialAuthButtons
          enabledProviders={providers}
          pendingProvider={providerPending}
          disabled={signInMutation.isPending}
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

        <Button
          testID="login-guest-continue"
          label="Misafir olarak devam et"
          variant="ghost"
          size="md"
          fullWidth
          onPress={() => {
            void markOnboardingCompleted();
            router.replace('/(tabs)/home');
          }}
        />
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
