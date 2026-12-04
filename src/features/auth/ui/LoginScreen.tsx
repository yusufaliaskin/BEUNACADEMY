import React, { useMemo, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { AuthProviderId } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useSignIn } from '@/features/auth/hooks/useAuth';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { publishAuthenticatedSession, useAuthGate } from '@/providers/AuthGateContext';
import { consumePendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { markOnboardingCompleted } from '@/features/onboarding/onboardingStorage';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { SocialAuthButtons } from './SocialAuthButtons';
import {
  BrandLogo,
  Button,
  Card,
  PasswordField,
  SafeKeyboardContainer,
  Screen,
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
    <SafeKeyboardContainer>
      <Screen
        scroll
        edges={['top', 'right', 'bottom', 'left']}
        maxWidth="auth"
        contentStyle={styles.container}
        testID="login-screen"
      >
        <View style={styles.brandHeader}>
          <BrandLogo size={56} testID="login-brand-logo" />
          <Text variant="pageTitle" align="center">
            Giriş Yap
          </Text>
          <Text variant="body" tone="secondary" align="center">
            Beün Academy hesabınızla devam edin.
          </Text>
        </View>

        <View style={styles.form}>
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
            inputWrapperStyle={[styles.ovalField, { backgroundColor: colors.surfaceMuted }]}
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
            autoComplete="password"
            textContentType="password"
            returnKeyType="done"
            inputWrapperStyle={[styles.ovalField, { backgroundColor: colors.surfaceMuted }]}
            onChangeText={(value) => {
              setPassword(value);
              setFormError(null);
            }}
            onSubmitEditing={() => void handleSignIn()}
          />

          <View style={styles.recoveryRow}>
              <Button
                label="Şifremi unuttum"
                variant="ghost"
                size="md"
                style={styles.textButton}
                onPress={() => router.push('/(auth)/reset-password')}
              />
          </View>

          {formError ? (
            <View
              accessibilityRole="alert"
              style={[
                styles.errorBox,
                {
                  backgroundColor: colors.dangerSubtle,
                  borderColor: colors.danger,
                  borderRadius: RADIUS.md,
                },
              ]}
            >
              <Text variant="caption" tone="danger">
                {formError}
              </Text>
            </View>
          ) : null}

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
        </View>

        <View style={styles.footer}>
          <Text variant="body" tone="secondary">
            Henüz hesabınız yok mu?
          </Text>
          <Button
            label="Hesap oluştur"
            variant="ghost"
            size="md"
            style={styles.textButton}
            onPress={() => router.push('/(auth)/register')}
          />
        </View>

        <View style={styles.guestFooter}>
          <Button
            testID="login-guest-continue"
            label="Misafir olarak devam et"
            variant="secondary"
            size="lg"
            fullWidth
            onPress={() => {
              void markOnboardingCompleted();
              router.replace('/(tabs)/home');
            }}
          />
          <Text variant="caption" tone="muted" align="center">
            Kursları ve önizlemeleri giriş yapmadan inceleyebilirsiniz.
          </Text>
        </View>
      </Screen>

      <Modal visible={Boolean(mfaFactorId)} transparent animationType="fade" onRequestClose={() => void handleMfaCancel()}>
        <View style={styles.mfaBackdrop}>
          <Card style={styles.mfaCard} testID="login-mfa-modal">
            <Text variant="sectionTitle" align="center">İki Aşamalı Doğrulama</Text>
            <Text variant="body" tone="secondary" align="center">
              Kimlik doğrulayıcı uygulamanızdaki 6 haneli kodu girin.
            </Text>
            <TextField
              label="Doğrulama kodu"
              value={mfaCode}
              onChangeText={setMfaCode}
              keyboardType="number-pad"
              maxLength={6}
            />
            {mfaError ? <Text variant="caption" tone="danger">{mfaError}</Text> : null}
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
          </Card>
        </View>
      </Modal>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.xxxl,
    gap: SPACING.xl,
  },
  brandHeader: {
    alignItems: 'center',
    overflow: 'visible',
    gap: SPACING.xs,
  },
  form: {
    gap: SPACING.md,
  },
  flexSpacer: {
    flexGrow: 1,
    minHeight: SPACING.xl,
  },
  ovalField: {
    borderRadius: RADIUS.pill,
  },
  recoveryRow: {
    alignItems: 'flex-end',
    marginTop: -SPACING.sm,
  },
  textButton: {
    paddingHorizontal: SPACING.xs,
    paddingVertical: 0,
  },
  providerGroup: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth * 2,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  guestFooter: {
    gap: SPACING.xs,
    paddingTop: SPACING.sm,
  },
  mfaBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(4,10,22,0.72)',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  mfaCard: {
    gap: SPACING.md,
  },
  errorBox: {
    borderWidth: 1,
    padding: SPACING.md,
    borderCurve: 'continuous',
  },
});
