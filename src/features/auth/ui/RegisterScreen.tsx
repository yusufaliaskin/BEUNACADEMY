import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { skipToken, useQuery } from '@tanstack/react-query';
import { env } from '@/config/env';
import type { AuthProviderId, AuthSession } from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import {
  SupabaseAuthRepository,
  type ExtendedAccessPolicyMode,
} from '@/features/auth/data/supabaseAuthRepository';
import { useSignUp } from '@/features/auth/hooks/useAuth';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { publishAuthenticatedSession, useAuthGate } from '@/providers/AuthGateContext';
import { consumePendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { SocialAuthButtons } from './SocialAuthButtons';
import { acceptLegalDocuments, listPublishedLegalDocuments, markPendingLegalAcceptance } from '@/features/legal/data/legalRepository';
import {
  BrandLogo,
  Button,
  Card,
  Checkbox,
  Header,
  Icon,
  PasswordField,
  SafeKeyboardContainer,
  Screen,
  Text,
  TextField,
} from '@/design-system/primitives';

export interface RegisterScreenProps {
  readonly authRepo?: AuthRepository;
  readonly accessPolicyMode?: ExtendedAccessPolicyMode;
}

export function RegisterScreen({ authRepo, accessPolicyMode }: RegisterScreenProps) {
  const router = useRouter();
  const legalDocsQuery = useQuery({
    queryKey: ['legal', 'published'],
    queryFn: () => listPublishedLegalDocuments(),
    staleTime: 60_000,
  });
  const { colors } = useTheme();
  const { setSessionState, setRestoreError } = useAuthGate();

  const resolvedPolicy: ExtendedAccessPolicyMode =
    accessPolicyMode ??
    (process.env.ACCESS_POLICY_MODE as ExtendedAccessPolicyMode | undefined) ??
    env.EXPO_PUBLIC_AUTH_POLICY;

  const isClosedPolicy =
    resolvedPolicy === 'closed_staging' || resolvedPolicy === 'invite_or_allowlist';

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () =>
      authRepo ??
      appServices?.auth ??
      new SupabaseAuthRepository({ accessPolicyMode: resolvedPolicy }),
    [authRepo, appServices, resolvedPolicy],
  );
  const signUpMutation = useSignUp(repo);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState<string | null>(null);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingSession, setPendingSession] = useState<AuthSession | null>(null);
  const [providerPending, setProviderPending] = useState<AuthProviderId | null>(null);
  const submitLockRef = useRef(false);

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
  const passwordMismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const passwordConfirmationError =
    confirmPasswordError ?? (passwordMismatch ? 'Parolalar eşleşmiyor.' : null);
  const isFormIncomplete =
    !displayName.trim() ||
    !email.trim() ||
    !password ||
    !confirmPassword ||
    !acceptTerms ||
    passwordMismatch;

  const handleSignUp = async () => {
    if (
      isClosedPolicy ||
      isFormIncomplete ||
      submitLockRef.current ||
      signUpMutation.isPending
    ) {
      return;
    }
    setFormError(null);
    setConfirmPasswordError(null);

    if (!confirmPassword) {
      setConfirmPasswordError('Parola tekrarını girin.');
      return;
    }
    if (passwordMismatch) {
      setConfirmPasswordError('Parolalar eşleşmiyor.');
      return;
    }

    submitLockRef.current = true;
    try {
      const outcome = await signUpMutation.mutateAsync({
        displayName: displayName.trim(),
        email: email.trim(),
        password,
        acceptTerms,
      });

      void (async () => {
        try {
          const docs = await listPublishedLegalDocuments();
          const ids = docs.map((doc) => doc.id);
          if (ids.length === 0) return;
          if (outcome.session) await acceptLegalDocuments(outcome.session.user.id, ids);
          else await markPendingLegalAcceptance(ids);
        } catch {
          // Acceptance will be requested by the consent gate after sign-in.
        }
      })();
      if (outcome.session) {
        setPendingSession(outcome.session);
        return;
      }

      if (outcome.requiresEmailVerification) {
        router.push({ pathname: '/(auth)/verify-email', params: { email: email.trim() } });
      }
    } catch (error) {
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Kayıt işlemi tamamlanamadı.';
      setFormError(safeMessage);
    } finally {
      submitLockRef.current = false;
    }
  };

  if (pendingSession) {
    return (
      <SafeKeyboardContainer>
        <Screen maxWidth="auth" contentStyle={styles.successContainer} testID="register-success">
          <View style={[styles.successBadge, { backgroundColor: colors.successSubtle }]}>
            <Icon name="checkmark" size={36} tone="success" />
          </View>
          <Text variant="pageTitle" align="center">Kayıt Başarılı</Text>
          <Text variant="body" tone="secondary" align="center">
            Hesabınız oluşturuldu. Öğrenme ilerlemeniz artık bu hesaba bağlı.
          </Text>
          <Button
            label="Devam Et"
            variant="primary"
            size="lg"
            fullWidth
            onPress={() => {
              void publishAuthenticatedSession(
                pendingSession,
                setSessionState,
                setRestoreError,
                appServices ? (accountId) => appServices.transitionAccount(accountId) : undefined,
              ).then(() => {
                router.replace((consumePendingProtectedPath() ?? '/(tabs)/home') as Href);
              });
            }}
            testID="register-success-continue"
          />
          <Button label="Giriş ekranına dön" variant="ghost" size="md" fullWidth onPress={() => router.replace('/(auth)/login')} />
        </Screen>
      </SafeKeyboardContainer>
    );
  }

  return (
    <SafeKeyboardContainer>
      <Screen
        scroll
        edges={['top', 'right', 'bottom', 'left']}
        maxWidth="auth"
        contentStyle={styles.container}
        testID="register-screen"
      >
        <View style={styles.header}>
          <BrandLogo size={56} testID="register-brand-logo" />
          <Header
            title="Hesap Oluştur"
            subtitle="Beün Academy'de öğrenmeye başla."
            showBack
            onBack={() => router.back()}
          />
        </View>

        {isClosedPolicy ? (
          <Card style={styles.card}>
            <Text variant="sectionTitle">Kayıt şu anda kapalı</Text>
            <Text variant="body" tone="secondary">
              Beün Academy erişimi şu anda yalnızca davetiye veya yetkili kurumsal hesaplarla
              sınırlıdır. Hesabınız tanımlıysa giriş ekranından oturum açabilirsiniz.
            </Text>
            <Button
              label="Giriş Ekranına Dön"
              variant="primary"
              size="lg"
              fullWidth
              onPress={() => router.replace('/(auth)/login')}
            />
          </Card>
        ) : (
          <View style={styles.form}>
            {resolvedPolicy === 'university_domain' ||
            resolvedPolicy === 'university_restricted' ? (
              <Text variant="caption" tone="accent">
                Yalnızca @beun.edu.tr kurumsal e-posta adresleriyle kayıt yapılabilir.
              </Text>
            ) : null}

            <TextField
              label="E-posta"
              accessibilityLabel="E-posta"
              placeholder="ornek@beun.edu.tr"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              inputWrapperStyle={[styles.ovalField, { backgroundColor: colors.surfaceMuted }]}
            />
            <TextField
              label="Ad Soyad"
              accessibilityLabel="Ad Soyad"
              placeholder="Adınız ve soyadınız"
              value={displayName}
              onChangeText={setDisplayName}
              autoComplete="name"
              textContentType="name"
              inputWrapperStyle={[styles.ovalField, { backgroundColor: colors.surfaceMuted }]}
            />
            <PasswordField
              label="Parola"
              accessibilityLabel="Parola"
              helperText="En az 8 karakter"
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                setConfirmPasswordError(null);
              }}
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="next"
              inputWrapperStyle={[styles.ovalField, { backgroundColor: colors.surfaceMuted }]}
            />
            <PasswordField
              label="Parola tekrarı"
              accessibilityLabel="Parola tekrarı"
              helperText="Parolanızı doğrulamak için yeniden girin."
              error={passwordConfirmationError}
              value={confirmPassword}
              onChangeText={(value) => {
                setConfirmPassword(value);
                setConfirmPasswordError(null);
              }}
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="done"
              onSubmitEditing={() => void handleSignUp()}
              inputWrapperStyle={[styles.ovalField, { backgroundColor: colors.surfaceMuted }]}
            />

            <Checkbox
              label={legalDocsQuery.data && legalDocsQuery.data.length > 0
                ? 'Kullanım koşullarını ve gizlilik politikasını kabul ediyorum'
                : 'Hesabımın oluşturulmasını ve verilerimin hizmet için işlenmesini onaylıyorum'}
              checked={acceptTerms}
              onChange={setAcceptTerms}
            />
            {legalDocsQuery.data && legalDocsQuery.data.length > 0 ? (
              <View style={styles.legalLinks}>
                <Text variant="caption" tone="secondary">
                  Kabul etmeden önce belgeleri okuyabilirsiniz.
                </Text>
                {legalDocsQuery.data.map((doc) => (
                  <Text
                    key={doc.id}
                    variant="caption"
                    tone="accent"
                    onPress={() => router.push(`/legal/${doc.id}` as Href)}
                  >
                    {doc.title} (v{doc.version})
                  </Text>
                ))}
              </View>
            ) : legalDocsQuery.data ? (
              <Text variant="caption" tone="secondary">
                Kurumsal yasal metinler henüz yayımlanmadı. Onaylanmış metin yayımlandığında kabulünüz ayrıca istenecek; sahte bir kabul kaydı oluşturulmaz.
              </Text>
            ) : null}

            {formError ? (
              <View
                accessibilityRole="alert"
                style={[
                  styles.noticeBox,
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
              label="Kayıt Ol"
              variant="primary"
              size="lg"
              fullWidth
              loading={signUpMutation.isPending}
              disabled={isFormIncomplete || signUpMutation.isPending}
              onPress={() => void handleSignUp()}
            />

            <SocialAuthButtons
              enabledProviders={providers}
              pendingProvider={providerPending}
              disabled={signUpMutation.isPending}
              onProviderPress={(provider) => void handleProviderSignIn(provider)}
              testIDPrefix="register-provider"
            />
          </View>
        )}

        {!isClosedPolicy ? (
          <View style={styles.footer}>
            <Text variant="body" tone="secondary">
              Zaten hesabınız var mı?
            </Text>
            <Button
              label="Giriş yap"
              variant="ghost"
              size="md"
              style={styles.textButton}
              onPress={() => router.replace('/(auth)/login')}
            />
          </View>
        ) : null}
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  legalLinks: { gap: SPACING.xs },
  successContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: SPACING.md },
  successBadge: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center' },
  container: {
    gap: SPACING.lg,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.xxxl,
  },
  header: {
    gap: SPACING.sm,
  },
  form: {
    gap: SPACING.sm,
  },
  ovalField: {
    borderRadius: RADIUS.pill,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  textButton: {
    paddingHorizontal: SPACING.xs,
    paddingVertical: 0,
  },
  card: {
    gap: SPACING.md,
    borderCurve: 'continuous',
  },
  noticeBox: {
    borderWidth: 1,
    padding: SPACING.md,
    borderCurve: 'continuous',
  },
});
