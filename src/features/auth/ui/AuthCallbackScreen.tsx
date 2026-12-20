import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useExchangeAuthCode } from '@/features/auth/hooks/useAuth';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { publishAuthenticatedSession, useAuthGate } from '@/providers/AuthGateContext';
import { consumePendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { authCallbackUrl } from '@/services/auth/pkce';
import { SPACING } from '@/design-system/tokens';
import { BrandLogo, Button, Card, ErrorState, Screen, Skeleton, Text } from '@/design-system/primitives';
import { ResetPasswordScreen } from './ResetPasswordScreen';

export interface AuthCallbackScreenProps {
  readonly authRepo?: AuthRepository;
  readonly callbackUrl?: string;
}

export function AuthCallbackScreen({ authRepo, callbackUrl }: AuthCallbackScreenProps) {
  const router = useRouter();
  const { url, code, error, state, expires_at, exp, token_hash, type } = useLocalSearchParams<{
    url?: string;
    code?: string;
    error?: string;
    state?: string;
    expires_at?: string;
    exp?: string;
    token_hash?: string;
    type?: string;
  }>();
  const { setSessionState, setRestoreError } = useAuthGate();
  const appServices = useOptionalAppServices();
  const repo = useMemo(() => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(), [authRepo, appServices]);
  const exchangeMutation = useExchangeAuthCode(repo);

  const callbackParams = new URLSearchParams();
  for (const [key, value] of Object.entries({ code, error, state, expires_at, exp, token_hash, type })) {
    if (Array.isArray(value)) value.forEach((entry) => callbackParams.append(key, entry));
    else if (typeof value === 'string') callbackParams.set(key, value);
  }
  const origin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location?.origin : undefined;
  const query = callbackParams.toString();
  const routeUrl = query ? `${authCallbackUrl(origin)}?${query}` : '';
  const resolvedUrl = callbackUrl ?? (typeof url === 'string' ? url : routeUrl);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [recoveryUrl, setRecoveryUrl] = useState<string | null>(null);
  const [instructorInvite, setInstructorInvite] = useState(false);
  const attemptedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!resolvedUrl) return;
    if (attemptedUrlRef.current === resolvedUrl) return;
    attemptedUrlRef.current = resolvedUrl;

    exchangeMutation
      .mutateAsync(resolvedUrl)
      .then(async (session) => {
        if (attemptedUrlRef.current !== resolvedUrl) return;
        if (session.purpose === 'password-recovery' || session.purpose === 'instructor-invite') {
          setInstructorInvite(session.purpose === 'instructor-invite');
          setRecoveryUrl(resolvedUrl);
          return;
        }
        if (repo.getPendingMfa) {
          let mfa: Awaited<ReturnType<NonNullable<AuthRepository['getPendingMfa']>>> | null = null;
          try {
            mfa = await repo.getPendingMfa();
          } catch (mfaErr) {
            await repo.signOut?.().catch(() => undefined);
            if (attemptedUrlRef.current !== resolvedUrl) return;
            const safeMsg =
              mfaErr && typeof mfaErr === 'object' && 'safeMessage' in mfaErr
                ? String((mfaErr as { safeMessage: string }).safeMessage)
                : 'İki adımlı doğrulama durumu kontrol edilemedi.';
            setErrorText(safeMsg);
            return;
          }
          if (!mfa.ok) {
            await repo.signOut?.().catch(() => undefined);
            if (attemptedUrlRef.current !== resolvedUrl) return;
            setErrorText(mfa.error.safeMessage || 'İki adımlı doğrulama durumu kontrol edilemedi.');
            return;
          }
          if (mfa.data) {
            await repo.signOut?.().catch(() => undefined);
            if (attemptedUrlRef.current !== resolvedUrl) return;
            setErrorText('İki adımlı doğrulama gerekli. Lütfen giriş ekranından devam edin.');
            return;
          }
        }
        await publishAuthenticatedSession(
          session,
          setSessionState,
          setRestoreError,
          appServices ? (accountId) => appServices.transitionAccount(accountId) : undefined,
        );
        router.replace((consumePendingProtectedPath() ?? '/(tabs)/home') as Href);
      })
      .catch((error) => {
        if (attemptedUrlRef.current !== resolvedUrl) return;
        const safeMessage =
          error && typeof error === 'object' && 'safeMessage' in error
            ? String((error as { safeMessage: string }).safeMessage)
            : 'Doğrulama bağlantısının süresi dolmuş veya geçersiz.';
        setErrorText(safeMessage);
      });
  }, [exchangeMutation, repo, resolvedUrl, router, setSessionState, setRestoreError, appServices]);

  if (recoveryUrl && recoveryUrl === resolvedUrl) {
    return <ResetPasswordScreen authRepo={repo} linkRecovery instructorInvite={instructorInvite} />;
  }

  const effectiveError = !resolvedUrl ? 'Doğrulama bağlantısı eksik veya geçersiz.' : errorText;

  return (
    <Screen scroll maxWidth="auth" contentStyle={styles.container} testID="auth-callback-screen">
      {effectiveError ? (
        <View style={styles.errorWrap}>
          <ErrorState
            title="Doğrulama Başarısız"
            message={effectiveError}
          />
          <Button
            label="Giriş ekranına dön"
            variant="primary"
            size="lg"
            fullWidth
            onPress={() => router.replace('/(auth)/login')}
          />
          <Button
            label="Yeni bağlantı iste"
            variant="secondary"
            size="lg"
            fullWidth
            onPress={() => router.replace('/(auth)/reset-password')}
          />
        </View>
      ) : (
        <Card style={styles.loadingCard}>
          <BrandLogo size={56} />
          <Skeleton height={20} width="75%" />
          <Text variant="body" tone="secondary" align="center">
            Oturum bağlantısı doğrulanıyor…
          </Text>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: SPACING.lg,
  },
  loadingCard: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.xl,
  },
  errorWrap: {
    gap: SPACING.md,
  },
});
