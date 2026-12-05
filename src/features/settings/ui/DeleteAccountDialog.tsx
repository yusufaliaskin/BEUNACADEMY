import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { useLanguage } from '@/localization/languageStore';
import { TR_STRINGS } from '@/localization';
import { ELEVATION, RADIUS, SPACING } from '@/design-system/tokens';
import {
  Button,
  PasswordField,
  SafeKeyboardContainer,
  Text,
  TextField,
} from '@/design-system/primitives';

export const DELETE_CONFIRMATION_PHRASE = 'HESABIMI SIL';

export interface DeleteAccountDialogProps {
  readonly visible: boolean;
  readonly loading?: boolean;
  readonly errorMessage?: string | null;
  readonly passwordRequired?: boolean;
  readonly onConfirm: (input: {
    readonly reauthTokenOrPassword: string;
    readonly confirmationPhrase: string;
  }) => void;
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

  const canConfirm =
    (!passwordRequired || password.trim().length > 0) &&
    phrase.trim().toUpperCase() === DELETE_CONFIRMATION_PHRASE &&
    !loading;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <SafeKeyboardContainer>
        <Pressable
          style={[styles.backdrop, { backgroundColor: colors.scrim }]}
          onPress={onCancel}
          accessibilityLabel={TR_STRINGS.common.cancel}
        >
          <Pressable
            accessibilityViewIsModal
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.dialog,
              ELEVATION.elevated,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.danger,
                borderRadius: RADIUS.sheet,
              },
            ]}
          >
            <Text variant="sectionTitle" tone="danger">
              Hesap Silme Talebi
            </Text>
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
                value={password}
                onChangeText={setPassword}
              />
            ) : (
              <Text variant="caption" tone="secondary">
                OAuth hesabı: parola yerine onay ifadesi ve yetkili ekip doğrulaması kullanılır.
              </Text>
            )}

            <TextField
              label={`Onay İfadesi (${DELETE_CONFIRMATION_PHRASE})`}
              accessibilityLabel="Hesap Silme Onay İfadesi"
              value={phrase}
              onChangeText={setPhrase}
              autoCapitalize="characters"
              autoCorrect={false}
            />

            {errorMessage ? (
              <Text variant="caption" tone="danger" accessibilityRole="alert">
                {errorMessage}
              </Text>
            ) : null}

            <View style={styles.actions}>
              <Button
                label={TR_STRINGS.common.cancel}
                variant="ghost"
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
                  })
                }
              />
            </View>
          </Pressable>
        </Pressable>
      </SafeKeyboardContainer>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
});
