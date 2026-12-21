import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, ActivityIndicator, type TextInputInstance } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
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
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { SocialAuthButtons } from './SocialAuthButtons';
import { AuthLayout, AuthNotice } from './AuthLayout';
import { TurnstileWidget } from '@/features/auth/components/TurnstileWidget';
import { useTurnstileCaptcha } from '@/features/auth/components/useTurnstileCaptcha';
import { TURNSTILE_MESSAGES } from '@/features/auth/components/TurnstileWidget.types';
import { acceptLegalDocuments, listPublishedLegalDocuments, type LegalDocument } from '@/features/legal/data/legalRepository';
import { selectTermsDocument } from '@/features/legal/hooks/useLegal';
import { localeTag, useLanguage } from '@/localization/languageStore';
import { validatePersonName, type PersonNameErrors } from '@/features/auth/domain/accountValidation';
import { resolveWorkspaceRoute } from '@/features/auth/domain/permissions';
import {
  Button,
  Checkbox,
  Icon,
  PasswordField,
  Text,
  TextField,
} from '@/design-system/primitives';
import { getFocusRingStyle, useFocusRing } from '@/design-system/primitives/focusRing';

export interface RegisterScreenProps {
  readonly authRepo?: AuthRepository;
  readonly accessPolicyMode?: ExtendedAccessPolicyMode;
}

export function RegisterScreen({ authRepo, accessPolicyMode }: RegisterScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const legalDocsQuery = useQuery({
    queryKey: ['legal', 'published'],
    queryFn: () => listPublishedLegalDocuments(),
    staleTime: 60_000,
  });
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
  const captcha = useTurnstileCaptcha();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [nameErrors, setNameErrors] = useState<PersonNameErrors>({});
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState<string | null>(null);
  const language = useLanguage();
  const terms = selectTermsDocument(legalDocsQuery.data ?? [], localeTag(language));
  const [acceptedTermsId, setAcceptedTermsId] = useState<string | null>(null);
  const acceptTerms = Boolean(terms && acceptedTermsId === terms.id);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingSession, setPendingSession] = useState<AuthSession | null>(null);
  const [providerPending, setProviderPending] = useState<AuthProviderId | null>(null);
  const submitLockRef = useRef(false);
  const lastNameRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const confirmPasswordRef = useRef<TextInputInstance>(null);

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
    !firstName.trim() ||
    !lastName.trim() ||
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

    const name = validatePersonName({ firstName, lastName });
    setNameErrors(name.errors);
    if (!name.ok) return;

    if (!confirmPassword) {
      setConfirmPasswordError('Parola tekrarını girin.');
      return;
    }
    if (passwordMismatch) {
      setConfirmPasswordError('Parolalar eşleşmiyor.');
      return;
    }
    if (captcha.enabled && !captcha.token) {
      setFormError(TURNSTILE_MESSAGES.required);
      return;
    }

    submitLockRef.current = true;
    try {
      const outcome = await signUpMutation.mutateAsync({
        firstName: name.firstName,
        lastName: name.lastName,
        email: email.trim(),
        password,
        acceptTerms,
        ...(captcha.token ? { captchaToken: captcha.token } : {}),
      });

      if (outcome.session?.user.emailConfirmedAt && terms) {
        try {
          await acceptLegalDocuments(outcome.session.user.id, [terms.id]);
        } catch {
          // The authenticated consent gate will request acceptance again.
        }
      }
      if (outcome.session) {
        setPendingSession(outcome.session);
        return;
      }

      if (outcome.requiresEmailVerification) {
        router.push({ pathname: '/(auth)/verify-email', params: { email: email.trim() } });
      }
    } catch (error) {
      // The challenge is single use: a failed attempt must solve a new one.
      captcha.reset();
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
      <AuthLayout
        testID="register-success"
        title="Kayıt Başarılı"
        subtitle="Hesabınız oluşturuldu."
      >
        <View style={styles.successStack}>
          <View style={[styles.successBadge, { backgroundColor: colors.successSubtle }]}>
            <Icon name="checkmark" size={36} color={colors.success} />
          </View>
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
              ).then(async () => {
                const profile = appServices
                  ? await appServices.profile.getProfile().catch(() => null)
                  : null;
                const role = profile?.ok ? profile.data.role : pendingSession.role;
                router.replace((consumePendingProtectedPath() ?? resolveWorkspaceRoute(role)) as Href);
              });
            }}
            testID="register-success-continue"
          />
          <Button label="Giriş ekranına dön" variant="ghost" size="md" fullWidth onPress={() => router.replace('/(auth)/login')} />
        </View>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      testID="register-screen"
      compact
      logoTestID="register-brand-logo"
      title="Hesap Oluştur"
      showBack
      onBack={() => safeBack(router, '/(auth)/login')}
      footer={
        !isClosedPolicy ? (
          <View style={styles.footer}>
            <Text variant="body" tone="secondary">
              Zaten hesabınız var mı?
            </Text>
            <InlineLink
              label="Giriş yap"
              onPress={() => router.replace('/(auth)/login')}
              testID="register-login-link"
            />
          </View>
        ) : null
      }
    >
      {isClosedPolicy ? (
        <View style={styles.closedBlock}>
          <Text variant="sectionTitle">Kayıt şu anda kapalı</Text>
          <Text variant="body" tone="secondary">
            Erişim yalnızca davet veya kurumsal hesaplarla sınırlıdır. Hesabınız tanımlıysa giriş yapabilirsiniz.
          </Text>
          <Button
            label="Giriş Ekranına Dön"
            variant="primary"
            size="lg"
            fullWidth
            onPress={() => router.replace('/(auth)/login')}
          />
        </View>
      ) : (
        <>
          {resolvedPolicy === 'university_domain' ||
          resolvedPolicy === 'university_restricted' ? (
            <Text variant="caption" tone="accent">
              Yalnızca @beun.edu.tr e-posta adresleriyle kayıt yapılabilir.
            </Text>
          ) : null}

          <TextField
            label="Ad"
            accessibilityLabel="Ad"
            placeholder="Adınız"
            value={firstName}
            onChangeText={(value) => {
              setFirstName(value);
              setNameErrors((prev) => ({ ...prev, firstName: undefined }));
            }}
            error={nameErrors.firstName}
            autoComplete="given-name"
            textContentType="givenName"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => lastNameRef.current?.focus()}
          />
          <TextField
            label="Soyad"
            inputRef={lastNameRef}
            accessibilityLabel="Soyad"
            placeholder="Soyadınız"
            value={lastName}
            onChangeText={(value) => {
              setLastName(value);
              setNameErrors((prev) => ({ ...prev, lastName: undefined }));
            }}
            error={nameErrors.lastName}
            autoComplete="family-name"
            textContentType="familyName"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => emailRef.current?.focus()}
          />
          <TextField
            label="E-posta"
            inputRef={emailRef}
            accessibilityLabel="E-posta"
            placeholder="ornek@beun.edu.tr"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
          <PasswordField
            label="Parola"
            inputRef={passwordRef}
            accessibilityLabel="Parola"
            placeholder="En az 8 karakter"
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              setConfirmPasswordError(null);
            }}
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => confirmPasswordRef.current?.focus()}
            reserveMessageSpace
          />
          <PasswordField
            label="Parola tekrarı"
            inputRef={confirmPasswordRef}
            accessibilityLabel="Parola tekrarı"
            placeholder="Parolanızı tekrar girin"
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
            reserveMessageSpace
          />

          <View style={[styles.consentGroup, { borderColor: colors.border.subtle }]}>
          <Text variant="sectionTitle" accessibilityRole="header">Yasal onay</Text>
          {legalDocsQuery.isLoading ? (
            <ActivityIndicator
              size="small"
              accessibilityLabel="Yasal belgeler yükleniyor"
              testID="register-legal-loading"
            />
          ) : legalDocsQuery.isError ? (
            <View style={styles.legalLinks}>
              <Text variant="caption" tone="danger" accessibilityRole="alert">
                Yasal belgeler yüklenemedi.
              </Text>
              <Button
                label="Tekrar Dene"
                variant="secondary"
                size="sm"
                onPress={() => void legalDocsQuery.refetch()}
                testID="register-legal-retry"
              />
            </View>
          ) : legalDocsQuery.data && legalDocsQuery.data.length > 0 ? (
            <View style={[styles.legalLinks, styles.legalLinkList]}>
              {legalDocsQuery.data.map((doc) => (
                <LegalDocLink
                  key={doc.id}
                  doc={doc}
                  onPress={() => router.push(`/legal/${doc.id}` as Href)}
                />
              ))}
            </View>
          ) : null}
          {terms ? (
            <Checkbox
              label="Kullanım koşullarını kabul ediyorum"
              checked={acceptTerms}
              onChange={(checked) => setAcceptedTermsId(checked ? terms.id : null)}
              testID="register-terms-checkbox"
            />
          ) : !legalDocsQuery.isLoading && !legalDocsQuery.isError ? (
            <Text variant="caption" tone="secondary">Yayımlanmış kullanım koşulları şu anda mevcut değil.</Text>
          ) : null}

          </View>

          {captcha.enabled ? (
            <TurnstileWidget
              action="register"
              siteKey={captcha.siteKey}
              resetKey={captcha.resetKey}
              error={captcha.error}
              onToken={captcha.handleToken}
              onExpire={captcha.handleExpire}
              onError={captcha.handleError}
              testID="register-turnstile"
            />
          ) : null}

          {formError ? <AuthNotice message={formError} /> : null}

          <Button
            label="Kayıt Ol"
            testID="register-submit"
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
        </>
      )}
    </AuthLayout>
  );
}

function LegalDocLink({
  doc,
  onPress,
}: {
  readonly doc: LegalDocument;
  readonly onPress: () => void;
}) {
  const typeLabel =
    doc.documentType === 'privacy'
      ? 'Gizlilik bildirimi'
      : doc.documentType === 'kvkk'
        ? 'KVKK aydınlatma metni'
        : 'Kullanım koşulları';

  return (
    <InlineLink
      label={`${typeLabel} · ${doc.title} (v${doc.version})`}
      textVariant="caption"
      onPress={onPress}
      testID={`register-legal-link-${doc.id}`}
    />
  );
}

/**
 * Shared inline text link used by the auth footer and the legal document list.
 * The accessible name mirrors the visible label so screen readers announce the
 * document type (terms / privacy / KVKK) together with the title and version.
 */
function InlineLink({
  label,
  textVariant = 'label',
  onPress,
  testID,
}: {
  readonly label: string;
  readonly textVariant?: 'label' | 'caption';
  readonly onPress: () => void;
  readonly testID?: string;
}) {
  const { colors } = useTheme();
  const { focused, focusRingProps } = useFocusRing();

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      {...focusRingProps}
      style={({ pressed }) => [
        styles.inlineLink,
        { minHeight: getMinTouchTarget(), opacity: pressed ? 0.65 : 1 },
        getFocusRingStyle(colors.focus, focused),
      ]}
    >
      <Text variant={textVariant} tone="accent" style={styles.inlineLinkText}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  consentGroup: { borderTopWidth: 1, paddingTop: SPACING.md, gap: SPACING.xs },
  legalLinks: { gap: SPACING.xs },
  legalLinkList: { flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACING.md, rowGap: SPACING.xs },
  successStack: { alignItems: 'center', gap: SPACING.lg },
  successBadge: { width: 80, height: 80, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  closedBlock: { gap: SPACING.md },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  inlineLink: {
    maxWidth: '100%',
    flexShrink: 1,
    minWidth: 0,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
    borderRadius: RADIUS.xs + 2,
  },
  inlineLinkText: { flexShrink: 1 },
});
