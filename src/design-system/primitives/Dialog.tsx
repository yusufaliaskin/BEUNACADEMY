import React, { useContext, useEffect } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import {
  BORDER_WIDTH,
  RADIUS,
  SPACING,
  getElevationStyle,
} from '@/design-system/tokens';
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
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { dialogMaxWidth, height, isShortLandscape } = useWindowSizeClass();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const maxDialogHeight = Math.max(
    220,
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
            paddingTop: Math.max(insets.top, isShortLandscape ? SPACING.md : SPACING.xl),
            paddingBottom: Math.max(insets.bottom, isShortLandscape ? SPACING.md : SPACING.xl),
            paddingHorizontal: isShortLandscape ? SPACING.md : SPACING.xl,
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
  },
  card: {
    width: '100%',
    padding: SPACING.xl,
    borderWidth: BORDER_WIDTH.thin,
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
