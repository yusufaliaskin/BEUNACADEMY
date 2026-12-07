import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useTheme } from '@/providers/ThemeProvider';
import {
  getOnboardingCompletedSync,
  readOnboardingCompleted,
} from '@/features/onboarding/onboardingStorage';
import { SPACING } from '@/design-system/tokens';
import { BrandLogo, Button, Text } from '@/design-system/primitives';

export interface IndexScreenProps {
  readonly onboardingCompleted?: boolean;
}

/**
 * Splash & AuthGate entry router.
 * Waits for real session resolution without artificial delays or login flash.
 */
export default function IndexScreen({ onboardingCompleted = false }: IndexScreenProps) {
  const { status, isAuthenticated, enterGuestMode, restoreError, retrySessionRestore } = useAuthGate();
  const services = useOptionalAppServices();
  const { colors } = useTheme();
  const router = useRouter();
  const hasNavigatedRef = useRef(false);
  const [completed, setCompleted] = useState(() => onboardingCompleted || getOnboardingCompletedSync());
  const [slowAt, setSlowAt] = useState<number | null>(null);
  const restoreSlow = slowAt !== null && status === 'loading' && !restoreError;

  useEffect(() => {
    if (status !== 'loading' || restoreError) return undefined;
    const timer = setTimeout(() => setSlowAt(Date.now()), 8000);
    return () => clearTimeout(timer);
  }, [status, restoreError]);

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
      if (completed && !isAuthenticated && status !== 'loading') {
        enterGuestMode();
      }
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
  }, [completed, enterGuestMode, isAuthenticated, restoreError, router, services?.publicCatalog, status]);

  return (
    <View style={[styles.container, { backgroundColor: colors.canvas }]} testID="splash-auth-gate">
      <BrandLogo size={160} testID="splash-brand-logo" />
      {restoreError || restoreSlow ? (
        <View style={styles.errorBlock}>
          <Text variant="body" style={{ color: colors.text.primary }} align="center">
            {restoreError ?? 'Oturum denetimi beklenenden uzun sürüyor.'}
          </Text>
          <Button
            label="Tekrar dene"
            onPress={() => {
              setSlowAt(null);
              retrySessionRestore();
            }}
          />
          <Button
            label="Giriş ekranına git"
            variant="secondary"
            onPress={() => router.replace('/(auth)/login')}
          />
          <Button
            label="Oturum süresi doldu mu?"
            variant="ghost"
            onPress={() => router.replace('/session-expired' as never)}
            testID="splash-session-expired-link"
          />
        </View>
      ) : null}
    </View>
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
