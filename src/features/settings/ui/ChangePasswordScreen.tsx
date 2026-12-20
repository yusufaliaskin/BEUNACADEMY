import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { AppError } from '@/contracts/errors';
import type { AuthRepository } from '@/contracts/repositories';
import { SupabaseAuthRepository } from '@/features/auth/data/supabaseAuthRepository';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { Button, Card, ErrorState, Header, Icon, PasswordField, SafeKeyboardContainer, Screen, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';

export interface ChangePasswordScreenProps {
  readonly authRepo?: AuthRepository;
}

const MIN_PASSWORD_LENGTH = 8;

export function ChangePasswordScreen({ authRepo }: ChangePasswordScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => authRepo ?? appServices?.auth ?? new SupabaseAuthRepository(),
    [authRepo, appServices],
  );

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const submitLock = useRef(false);

  const validationError = (() => {
    if (currentPassword.length > 0 && currentPassword.length < MIN_PASSWORD_LENGTH) {
      return 'Mevcut parola en az 8 karakter olmalıdır.';
    }
    if (newPassword.length > 0 && newPassword.length < MIN_PASSWORD_LENGTH) {
      return 'Yeni parola en az 8 karakter olmalıdır.';
    }
    if (newPassword.length > 0 && newPassword === currentPassword) {
      return 'Yeni parola mevcut paroladan farklı olmalıdır.';
    }
    if (confirmPassword.length > 0 && confirmPassword !== newPassword) {
      return 'Yeni parola tekrarı eşleşmiyor.';
    }
    return null;
  })();

  const canSubmit =
    !saving &&
    currentPassword.length >= MIN_PASSWORD_LENGTH &&
    newPassword.length >= MIN_PASSWORD_LENGTH &&
    confirmPassword === newPassword &&
    newPassword !== currentPassword;

  const handleSubmit = async () => {
    if (!canSubmit || submitLock.current) return;
    submitLock.current = true;
    setSaving(true);
    setErrorMessage(null);
    try {
      const changePassword = repo.changePassword?.bind(repo);
      if (!changePassword) {
        setErrorMessage('Bu sürümde parola değiştirme kullanılamıyor.');
        return;
      }
      const result = await changePassword(currentPassword, newPassword);
      if (!result.ok) {
        setErrorMessage((result.error as AppError).safeMessage);
        return;
      }
      setSaved(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Parola güncellenemedi. Yeniden deneyin.';
      setErrorMessage(safeMessage);
    } finally {
      setSaving(false);
      submitLock.current = false;
    }
  };

  if (!session) {
    return (
      <Screen scroll maxWidth="auth" contentStyle={styles.container} testID="change-password-screen">
        <Header title="Parola Değiştir" showBack onBack={() => safeBack(router, '/settings/security')} />
        <ErrorState message="Parola değiştirmek için oturum açmanız gerekiyor." />
      </Screen>
    );
  }

  if (saved) {
    return (
      <Screen scroll contentStyle={styles.container} testID="change-password-success">
        <Header title="Parola Değiştir" showBack onBack={() => safeBack(router, '/settings/security')} />
        <Card style={styles.successCard}>
          <View style={[styles.successIcon, { backgroundColor: colors.successSubtle }]}>
            <Icon name="checkmark" size={28} color={colors.success} />
          </View>
          <Text variant="pageTitle" align="center">Parolanız güncellendi</Text>
          <Text variant="body" tone="secondary" align="center">
            Yeni parolanız kaydedildi. Güvenliğiniz için bu cihaz dışındaki oturumlar kapatıldı.
          </Text>
          <Button label="Ayarlara Dön" fullWidth size="lg" onPress={() => safeBack(router, '/settings/security')} testID="change-password-done" />
        </Card>
      </Screen>
    );
  }

  return (
    <SafeKeyboardContainer>
      <Screen scroll contentStyle={styles.container} testID="change-password-screen">
        <Header title="Parola Değiştir" showBack onBack={() => safeBack(router, '/settings/security')} />

        <Card style={styles.card}>
          <Text variant="body" tone="secondary">
            Güvenli doğrulama için önce mevcut parolanızı girin. Yeni parola en az {MIN_PASSWORD_LENGTH} karakter olmalıdır.
          </Text>
          <PasswordField
            label="Mevcut Parola"
            placeholder="Mevcut parolanızı girin"
            value={currentPassword}
            onChangeText={setCurrentPassword}
            autoComplete="current-password"
            textContentType="password"
            reserveMessageSpace
            testID="change-password-current"
          />
          <PasswordField
            label="Yeni Parola"
            placeholder="En az 8 karakter"
            value={newPassword}
            onChangeText={setNewPassword}
            autoComplete="new-password"
            textContentType="newPassword"
            reserveMessageSpace
            testID="change-password-new"
          />
          <PasswordField
            label="Yeni Parola Tekrarı"
            placeholder="Yeni parolanızı tekrar girin"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            autoComplete="new-password"
            textContentType="newPassword"
            onSubmitEditing={() => void handleSubmit()}
            reserveMessageSpace
            testID="change-password-confirm"
          />
          {validationError ? (
            <Text variant="caption" tone="danger" testID="change-password-validation">
              {validationError}
            </Text>
          ) : null}
          {errorMessage ? (
            <View testID="change-password-error">
              <Text variant="bodySmall" tone="danger" accessibilityRole="alert">
                {errorMessage}
              </Text>
            </View>
          ) : null}
          <Button
            label="Parolayı Güncelle"
            size="lg"
            fullWidth
            disabled={!canSubmit}
            loading={saving}
            onPress={() => void handleSubmit()}
            testID="change-password-submit"
          />
        </Card>
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
  },
  card: {
    gap: SPACING.md,
  },
  successCard: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.xl,
  },
  successIcon: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
