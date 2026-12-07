import React, { useContext, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { useLanguage } from '@/localization/languageStore';
import { TR_STRINGS } from '@/localization';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import { BORDER_WIDTH, RADIUS, SPACING, getElevationStyle } from '@/design-system/tokens';
import {
  Button,
  Icon,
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
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { dialogMaxWidth, height, isShortLandscape } = useWindowSizeClass();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const language = useLanguage();
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');

  const maxDialogHeight = Math.max(
    260,
    height - Math.max(insets.top + insets.bottom, SPACING.xxxl * 2),
  );

  useEffect(() => {
    if (!visible || typeof document === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel, visible]);

  const canConfirm =
    (!passwordRequired || password.trim().length > 0) &&
    phrase.trim().toUpperCase() === DELETE_CONFIRMATION_PHRASE &&
    !loading;

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={onCancel}
    >
      <SafeKeyboardContainer>
        <Pressable
          style={[
            styles.backdrop,
            {
              backgroundColor: colors.scrim,
              paddingTop: Math.max(insets.top, isShortLandscape ? SPACING.md : SPACING.xl),
              paddingBottom: Math.max(insets.bottom, isShortLandscape ? SPACING.md : SPACING.xl),
              paddingHorizontal: isShortLandscape ? SPACING.md : SPACING.xl,
            },
          ]}
          onPress={onCancel}
          accessibilityLabel={TR_STRINGS.common.cancel}
        >
          <Pressable
            accessibilityViewIsModal
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.dialog,
              getElevationStyle('elevated', resolvedMode),
              {
                maxWidth: dialogMaxWidth,
                maxHeight: maxDialogHeight,
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.border.subtle,
                borderRadius: RADIUS.dialog,
              },
            ]}
          >
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.scrollContent}
            >
              <View style={styles.headerRow}>
                <View style={[styles.iconBadge, { backgroundColor: colors.dangerSubtle }]}>
                  <Icon name="warning-outline" size={20} color={colors.danger} />
                </View>
                <Text variant="sectionTitle" tone="danger" style={styles.titleText}>
                  Hesap Silme Talebi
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

              {errorMessage ? (
                <Text variant="caption" tone="danger" accessibilityRole="alert">
                  {errorMessage}
                </Text>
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
                    })
                  }
                />
              </View>
            </ScrollView>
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
  },
  dialog: {
    width: '100%',
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.xl,
  },
  scrollContent: {
    gap: SPACING.md,
  },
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
