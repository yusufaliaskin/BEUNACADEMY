import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { DeleteAccountInput } from '@/contracts/models';
import { useTheme } from '@/providers/ThemeProvider';
import { useLanguage } from '@/localization/languageStore';
import { TR_STRINGS } from '@/localization';
import { RADIUS, SPACING } from '@/design-system/tokens';
import {
  BottomSheet,
  Button,
  Icon,
  PasswordField,
  Text,
  TextField,
} from '@/design-system/primitives';
import { TurnstileWidget } from '@/features/auth/components/TurnstileWidget';
import { useTurnstileCaptcha } from '@/features/auth/components/useTurnstileCaptcha';
import { TURNSTILE_MESSAGES } from '@/features/auth/components/TurnstileWidget.types';
import {
  DELETE_ACCOUNT_CONFIRMATION_PHRASE,
  normalizeDeletionConfirmation,
} from '@/features/auth/domain/accountValidation';
import { ManualDeletionRequestBlock } from '@/features/privacy/ui/ManualDeletionRequestBlock';

/** Canonical phrase shared with the server-side validator in `@/features/auth/domain/accountValidation`. */
export const DELETE_CONFIRMATION_PHRASE = DELETE_ACCOUNT_CONFIRMATION_PHRASE;

export interface DeleteAccountDialogProps {
  readonly visible: boolean;
  readonly loading?: boolean;
  readonly errorMessage?: string | null;
  readonly passwordRequired?: boolean;
  readonly onConfirm: (input: DeleteAccountInput) => void;
  readonly onCancel: () => void;
}

export function DeleteAccountDialog({
  visible,
  loading = false,
  errorMessage,
  passwordRequired = true,
  onConfirm,
  onCancel,
}: DeleteAccountDialogProps) {
  const { colors } = useTheme();
  const language = useLanguage();
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const captcha = useTurnstileCaptcha();

  // A failed deletion request invalidates the single-use challenge token, so a
  // fresh challenge is required before the next attempt.
  const previousErrorRef = useRef<string | null>(errorMessage ?? null);
  useEffect(() => {
    const current = errorMessage ?? null;
    const previous = previousErrorRef.current;
    previousErrorRef.current = current;
    if (current && current !== previous) captcha.reset();
  }, [errorMessage, captcha]);

  const canConfirm =
    (!passwordRequired || password.trim().length > 0) &&
    normalizeDeletionConfirmation(phrase) === DELETE_CONFIRMATION_PHRASE &&
    (!captcha.enabled || Boolean(captcha.token)) &&
    !loading;

  return (
    <BottomSheet
      visible={visible}
      title="Hesap Silme Talebi"
      onClose={onCancel}
      testID="delete-account-dialog"
    >
      <View style={styles.headerRow}>
        <View style={[styles.iconBadge, { backgroundColor: colors.dangerSubtle }]}>
          <Icon name="warning-outline" size={20} color={colors.danger} />
        </View>
        <Text variant="label" tone="danger" style={styles.titleText}>
          {language === 'en' ? 'Permanent account deletion request' : 'Kalıcı hesap silme talebi'}
        </Text>
      </View>

      <Text variant="body" tone="secondary">
        {language === 'en'
          ? passwordRequired
            ? `This does not delete your account immediately. After your password is verified, a secure deletion request is created and the authorized team processes it after identity verification. Enter your password and type ${DELETE_CONFIRMATION_PHRASE} to continue.`
            : `This does not delete your account immediately. Your OAuth account has no password; a secure deletion request is created and the authorized team verifies your identity before processing it. Type ${DELETE_CONFIRMATION_PHRASE} to continue.`
          : passwordRequired
            ? `Bu işlem hesabınızı hemen silmez. Parolanız doğrulandıktan sonra güvenli bir silme talebi oluşturulur ve yetkili ekip talebi kimlik doğrulaması sonrası işler. Devam etmek için parolanızı girin ve onay kutusuna ${DELETE_CONFIRMATION_PHRASE} yazın.`
            : `Bu işlem hesabınızı hemen silmez. OAuth hesabınızda parola bulunmuyor; güvenli bir silme talebi oluşturulur ve yetkili ekip kimlik doğrulaması sonrası işler. Devam etmek için onay kutusuna ${DELETE_CONFIRMATION_PHRASE} yazın.`}
      </Text>

      {passwordRequired ? (
        <PasswordField
          label="Mevcut Parola"
          accessibilityLabel="Mevcut Parola"
          placeholder="Mevcut parolanızı girin"
          value={password}
          onChangeText={setPassword}
          reserveMessageSpace
        />
      ) : (
        <Text variant="caption" tone="secondary">
          OAuth hesabı: parola yerine onay ifadesi ve yetkili ekip doğrulaması kullanılır.
        </Text>
      )}

      <TextField
        label={`Onay İfadesi (${DELETE_CONFIRMATION_PHRASE})`}
        accessibilityLabel="Hesap Silme Onay İfadesi"
        placeholder={DELETE_CONFIRMATION_PHRASE}
        value={phrase}
        onChangeText={setPhrase}
        autoCapitalize="characters"
        autoCorrect={false}
        reserveMessageSpace
      />

      {captcha.enabled ? (
        <>
          <TurnstileWidget
            action="delete_account"
            siteKey={captcha.siteKey}
            resetKey={captcha.resetKey}
            error={captcha.error}
            onToken={captcha.handleToken}
            onExpire={captcha.handleExpire}
            onError={captcha.handleError}
            testID="delete-account-turnstile"
          />
          {!captcha.token && !captcha.error ? (
            <Text variant="caption" tone="secondary" testID="delete-account-captcha-hint">
              {TURNSTILE_MESSAGES.required}
            </Text>
          ) : null}
        </>
      ) : null}

      {errorMessage ? (
        <Text variant="caption" tone="danger" accessibilityRole="alert">
          {errorMessage}
        </Text>
      ) : null}

      {/* The in-app request failed: the data subject keeps a manual erasure channel. */}
      {errorMessage ? (
        <ManualDeletionRequestBlock
          testID="delete-account-manual-deletion-channel"
          variant="inline"
        />
      ) : null}

      <View style={styles.actions}>
        <Button
          label={TR_STRINGS.common.cancel}
          variant="secondary"
          size="md"
          onPress={onCancel}
        />
        <Button
          label="Silme Talebi Gönder"
          variant="danger"
          size="md"
          disabled={!canConfirm}
          loading={loading}
          onPress={() =>
            onConfirm({
              reauthTokenOrPassword: passwordRequired ? password : '',
              confirmationPhrase: phrase.trim(),
              ...(captcha.token ? { captchaToken: captcha.token } : {}),
            })
          }
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleText: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
});
