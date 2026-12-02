import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { ELEVATION, RADIUS, SPACING } from '@/design-system/tokens';
import { Button } from './Button';
import { Text } from './Text';

export interface DialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}

export function Dialog({
  visible,
  title,
  message,
  confirmLabel = TR_STRINGS.common.confirm,
  cancelLabel = TR_STRINGS.common.cancel,
  destructive = false,
  onConfirm,
  onCancel,
  testID,
}: DialogProps) {
  const { colors, reduceMotion } = useTheme();
  const { dialogMaxWidth, height, isShortLandscape } = useWindowSizeClass();
  const maxDialogHeight = Math.max(220, height - SPACING.xxxl * 2);

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={onCancel}
    >
      <Pressable
        style={[
          styles.backdrop,
          {
            backgroundColor: colors.scrim,
            padding: isShortLandscape ? SPACING.md : SPACING.xl,
          },
        ]}
        onPress={onCancel}
        accessibilityLabel={cancelLabel}
      >
        <Pressable
          testID={testID}
          accessibilityViewIsModal
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.card,
            ELEVATION.elevated,
            {
              maxWidth: dialogMaxWidth,
              maxHeight: maxDialogHeight,
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.border.subtle,
              borderRadius: RADIUS.card,
            },
          ]}
        >
          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
          >
            <Text variant="sectionTitle">{title}</Text>
            <Text variant="body" tone="secondary">
              {message}
            </Text>
            <View style={styles.actions}>
              <Button label={cancelLabel} variant="secondary" size="md" onPress={onCancel} />
              <Button
                label={confirmLabel}
                variant={destructive ? 'danger' : 'primary'}
                size="md"
                onPress={onConfirm}
              />
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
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
  card: {
    width: '100%',
    padding: SPACING.xl,
    borderWidth: 1,
  },
  scrollContent: {
    gap: SPACING.md,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
});
