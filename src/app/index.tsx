import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import {
  getOnboardingCompletedSync,
  readOnboardingCompleted,
} from '@/features/onboarding/onboardingStorage';
import { SPACING } from '@/design-system/tokens';
import { BrandLogo, Button, Screen, Text } from '@/design-system/primitives';

export interface IndexScreenProps {
  readonly onboardingCompleted?: boolean;
}

/**
 * Splash & AuthGate entry router.
 * Waits for real session resolution without artificial delays or login flash.
 */
export default function IndexScreen({ onboardingCompleted = false }: IndexScreenProps) {
  const { status, restoreError, retrySessionRestore } = useAuthGate();
  const services = useOptionalAppServices();
  const router = useRouter();
  const hasNavigatedRef = useRef(false);
  const [completed, setCompleted] = useState(() => onboardingCompleted || getOnboardingCompletedSync());

  useEffect(() => {
    if (completed) return;
    let active = true;
    void readOnboardingCompleted().then((value) => {
      if (active && value) setCompleted(true);
    });
    return () => {
      active = false;
    };
  }, [completed]);

  useEffect(() => {
    if (hasNavigatedRef.current) return;
    if (services?.publicCatalog) {
      hasNavigatedRef.current = true;
      router.replace(completed ? '/(tabs)/home' : '/(auth)/onboarding');
      return;
    }
    if (status === 'loading' || restoreError) return;
    hasNavigatedRef.current = true;

    if (status === 'authenticated') {
      router.replace('/(tabs)/home');
      return;
    }

    router.replace(completed ? '/(auth)/login' : '/(auth)/onboarding');
  }, [completed, restoreError, router, services?.publicCatalog, status]);

  return (
    <Screen contentStyle={styles.container} testID="splash-auth-gate">
      <Animated.View entering={FadeIn.duration(280)}>
        <BrandLogo size={128} testID="splash-brand-logo" />
      </Animated.View>
      <Text variant="pageTitle" align="center">Beün Academy</Text>
      {status === 'loading' && !services?.publicCatalog ? (
        <Text variant="body" tone="secondary" align="center">Oturum kontrol ediliyor…</Text>
      ) : null}

      {restoreError ? (
        <View style={styles.errorBlock}>
          <Text variant="body" tone="secondary" align="center">{restoreError}</Text>
          <Button label="Tekrar dene" onPress={retrySessionRestore} />
          <Button label="Giriş ekranına git" variant="secondary" onPress={() => router.replace('/(auth)/login')} />
          <Button label="Oturum süresi doldu mu?" variant="ghost" onPress={() => router.replace('/session-expired' as never)} testID="splash-session-expired-link" />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xl,
  },
  errorBlock: {
    alignItems: 'center',
    gap: SPACING.sm,
    maxWidth: 340,
  },
});
