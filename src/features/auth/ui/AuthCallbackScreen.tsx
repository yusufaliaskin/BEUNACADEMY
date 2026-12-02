import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useExchangeAuthCode } from '@/features/auth/hooks/useAuth';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { publishAuthenticatedSession, useAuthGate } from '@/providers/AuthGateContext';
import { consumePendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { SPACING } from '@/design-system/tokens';
import { Button, Card, ErrorState, Screen, Skeleton, Text } from '@/design-system/primitives';

export interface AuthCallbackScreenProps {
  readonly authRepo?: AuthRepository;
  readonly callbackUrl?: string;
}

export function AuthCallbackScreen({ authRepo, callbackUrl }: AuthCallbackScreenProps) {
  const router = useRouter();
  const params = useLocalSearchParams<{ url?: string; code?: string }>();
  const { setSessionState, setRestoreError } = useAuthGate();
  const appServices = useOptionalAppServices();
  const repo = useMemo(() => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(), [authRepo, appServices]);
  const exchangeMutation = useExchangeAuthCode(repo);

  // Supabase PKCE redirects to a web path with `?code=`; rebuild the allowlisted URL
  // shape so the same validator and exchange path handle both deep links and web callbacks.
  const webCallbackUrl =
    typeof params.code === 'string' && params.code.length > 0 && typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/callback?code=${encodeURIComponent(params.code)}`
      : '';
  const resolvedUrl = callbackUrl ?? ((typeof params.url === 'string' ? params.url : '') || webCallbackUrl);
  const [errorText, setErrorText] = useState<string | null>(null);
  const attemptedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!resolvedUrl) return;
    if (attemptedUrlRef.current === resolvedUrl) return;
    attemptedUrlRef.current = resolvedUrl;

    exchangeMutation
      .mutateAsync(resolvedUrl)
      .then(async (session) => {
        await publishAuthenticatedSession(
          session,
          setSessionState,
          setRestoreError,
          appServices ? (accountId) => appServices.transitionAccount(accountId) : undefined,
        );
        router.replace((consumePendingProtectedPath() ?? '/(tabs)/home') as Href);
      })
      .catch((error) => {
        const safeMessage =
          error && typeof error === 'object' && 'safeMessage' in error
            ? String((error as { safeMessage: string }).safeMessage)
            : 'Doğrulama bağlantısının süresi dolmuş veya geçersiz.';
        setErrorText(safeMessage);
      });
  }, [exchangeMutation, resolvedUrl, router, setSessionState, setRestoreError, appServices]);

  const effectiveError = !resolvedUrl ? 'Doğrulama bağlantısı eksik veya geçersiz.' : errorText;

  return (
    <Screen maxWidth="auth" contentStyle={styles.container} testID="auth-callback-screen">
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
          <Skeleton height={20} width="75%" />
          <Text variant="body" tone="secondary">
            Oturum bağlantısı doğrulanıyor…
          </Text>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    gap: SPACING.lg,
  },
  loadingCard: {
    gap: SPACING.md,
  },
  errorWrap: {
    gap: SPACING.md,
  },
});
