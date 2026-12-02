import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { rememberPendingProtectedPath } from '@/providers/AuthSceneBoundary';
import { BottomSheet, Button, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export interface GuestAuthSheetProps {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly title?: string;
  readonly message?: string;
  /** Internal path restored after a successful sign-in. */
  readonly pendingPath?: string | null;
  readonly testID?: string;
}

/**
 * Bottom-sheet auth gate for guest actions that require a session.
 * Sign-in keeps the surface behind the sheet intact so guests are not thrown out of context.
 */
export function GuestAuthSheet({
  visible,
  onClose,
  title = 'Devam etmek için giriş yapın',
  message = 'Bu içeriği açmak, kursa katılmak ve ilerlemenizi kaydetmek için Beün Academy hesabınızla giriş yapın.',
  pendingPath,
  testID = 'guest-auth-sheet',
}: GuestAuthSheetProps) {
  const router = useRouter();

  const goTo = (href: Href) => {
    if (pendingPath) rememberPendingProtectedPath(pendingPath);
    onClose();
    router.push(href);
  };

  return (
    <BottomSheet visible={visible} title={title} onClose={onClose} testID={testID}>
      <Text variant="body" tone="secondary">
        {message}
      </Text>
      <View style={styles.actions}>
        <Button
          testID={`${testID}-login`}
          label="Giriş Yap"
          variant="primary"
          fullWidth
          onPress={() => goTo('/(auth)/login')}
        />
        <Button
          testID={`${testID}-register`}
          label="Hesap Oluştur"
          variant="secondary"
          fullWidth
          onPress={() => goTo('/(auth)/register')}
        />
        <Button
          testID={`${testID}-dismiss`}
          label="Şimdi değil"
          variant="ghost"
          fullWidth
          onPress={onClose}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  actions: {
    gap: SPACING.sm,
  },
});