import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { Button, Card, ErrorState, Header, PasswordField, SafeKeyboardContainer, Screen, Text, TextField } from '@/design-system/primitives';

export interface EmailChangeScreenProps {
  readonly authRepo?: AuthRepository;
}

export function EmailChangeScreen({ authRepo }: EmailChangeScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(),
    [authRepo, appServices],
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async () => {
    if (busy) return;
    setError(null);
    setSent(false);
    if (!repo.updateEmail) {
      setError('E-posta değiştirme bu sürümde kullanılamıyor.');
      return;
    }
    if (!session?.user.email) {
      setError('E-posta değiştirmek için oturum açın.');
      return;
    }
    setBusy(true);
    try {
      const reauth = await repo.signInWithPassword({
        email: session.user.email,
        password,
      });
      if (!reauth.ok) {
        setError('Parola doğrulanamadı. E-posta değişikliği başlatılmadı.');
        return;
      }
      const result = await repo.updateEmail(email);
      if (!result.ok) {
        setError(result.error.safeMessage);
        return;
      }
      setSent(true);
      setEmail('');
      setPassword('');
    } catch {
      setError('Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.');
    } finally {
      setBusy(false);
    }
  };

  if (!session) {
    return (
      <Screen contentStyle={styles.container}>
        <Header title="E-posta Değiştir" showBack onBack={() => safeBack(router, '/settings')} />
        <ErrorState message="E-posta değiştirmek için oturum açın." />
      </Screen>
    );
  }

  return (
    <SafeKeyboardContainer>
      <Screen scroll maxWidth="auth" contentStyle={styles.container} testID="email-change-screen">
        <Header title="E-posta Değiştir" showBack onBack={() => safeBack(router, '/settings')} />
        <Card style={styles.card}>
          <View style={[styles.currentEmailBox, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
            <Text variant="caption" tone="secondary">Mevcut e-posta</Text>
            <Text variant="bodySmall" testID="settings-current-email">{session.user.email ?? '—'}</Text>
          </View>
          <TextField
            label="Yeni e-posta"
            accessibilityLabel="Yeni e-posta"
            placeholder="ornek@beun.edu.tr"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            reserveMessageSpace
          />
          <PasswordField
            label="Mevcut Parola"
            accessibilityLabel="Mevcut Parola"
            placeholder="Mevcut parolanızı girin"
            value={password}
            onChangeText={setPassword}
            autoComplete="current-password"
            textContentType="password"
            reserveMessageSpace
          />
          <Text variant="caption" tone="secondary">
            Yeni adrese bir doğrulama bağlantısı gönderilir. Onaylanana kadar mevcut e-posta kullanılmaya devam eder.
          </Text>
          {error ? <Text variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</Text> : null}
          {sent ? <Text variant="bodySmall" tone="success" accessibilityLiveRegion="polite">Doğrulama bağlantısı gönderildi.</Text> : null}
          <Button
            label="Doğrulama Bağlantısı Gönder"
            variant="primary"
            size="lg"
            fullWidth
            loading={busy}
            disabled={busy || !email.trim() || !password}
            onPress={() => void handleSubmit()}
          />
        </Card>
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  currentEmailBox: {
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.thin,
    gap: SPACING.xs,
  },
});
