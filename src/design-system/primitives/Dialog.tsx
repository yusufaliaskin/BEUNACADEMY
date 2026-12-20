import React, { useContext } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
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
import { useModalReturnFocus } from './useModalReturnFocus';

export interface DialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  confirmLoading?: boolean;
  confirmDisabled?: boolean;
  errorMessage?: string | null;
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
  confirmLoading = false,
  confirmDisabled = false,
  errorMessage = null,
  onConfirm,
  onCancel,
  testID,
}: DialogProps) {
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { dialogMaxWidth, height, isShortLandscape } = useWindowSizeClass();
  const restoreFocus = useModalReturnFocus(visible);
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const maxDialogHeight = Math.max(
    220,
    height - Math.max(insets.top + insets.bottom, SPACING.xxxl * 2),
  );
  const requestCancel = () => {
    if (!confirmLoading) onCancel();
  };
  return (
    <Modal
      visible={visible}
      transparent
      accessibilityLabel={title}
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={requestCancel}
      onDismiss={restoreFocus}
    >
      <Pressable
        testID={testID ? `${testID}-backdrop` : undefined}
        style={[
          styles.backdrop,
          {
            backgroundColor: colors.scrim,
            paddingTop: Math.max(insets.top, isShortLandscape ? SPACING.md : SPACING.xl),
            paddingBottom: Math.max(insets.bottom, isShortLandscape ? SPACING.md : SPACING.xl),
            paddingHorizontal: isShortLandscape ? SPACING.md : SPACING.xl,
          },
        ]}
        onPress={requestCancel}
        accessible={false}
        focusable={false}
      >
        {/* Stops backdrop taps without creating an extra tab stop; child actions remain accessible. */}
        <Pressable
          testID={testID}
          accessibilityViewIsModal
          {...(Platform.OS === 'web' ? { role: 'dialog' as const, 'aria-modal': true, accessibilityLabel: title } : {})}
          focusable={false}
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
            <Text variant="sectionTitle" accessibilityRole="header">{title}</Text>
            <Text variant="body" tone="secondary">
              {message}
            </Text>
            {errorMessage ? (
              <Text
                variant="caption"
                tone="danger"
                accessibilityRole="alert"
                testID={testID ? `${testID}-error` : undefined}
              >
                {errorMessage}
              </Text>
            ) : null}
            <View style={styles.actions}>
              <Button
                label={cancelLabel}
                variant="secondary"
                size="md"
                disabled={confirmLoading}
                onPress={requestCancel}
                testID={testID ? `${testID}-cancel` : undefined}
              />
              <Button
                label={confirmLabel}
                variant={destructive ? 'danger' : 'primary'}
                size="md"
                loading={confirmLoading}
                disabled={confirmDisabled || confirmLoading}
                onPress={() => {
                  if (!confirmDisabled && !confirmLoading) onConfirm();
                }}
                testID={testID ? `${testID}-confirm` : undefined}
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
