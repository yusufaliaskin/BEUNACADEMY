import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { AnimatedPresence } from '@/design-system/motion';
import {
  BORDER_WIDTH,
  RADIUS,
  SPACING,
  Z_INDEX,
  getElevationStyle,
  getMinTouchTarget,
} from '@/design-system/tokens';
import { Icon } from './Icon';
import { Text } from './Text';

export type SnackbarTone = 'neutral' | 'success' | 'warning' | 'danger';

export interface SnackbarProps {
  visible: boolean;
  message: string;
  tone?: SnackbarTone;
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
}

export function Snackbar({
  visible,
  message,
  tone = 'neutral',
  actionLabel,
  onAction,
  testID,
}: SnackbarProps) {
  const { colors, resolvedMode } = useTheme();

  const iconByTone = {
    neutral: 'information-circle-outline',
    success: 'checkmark-circle-outline',
    warning: 'time-outline',
    danger: 'alert-circle-outline',
  } as const;

  const borderColorByTone: Record<SnackbarTone, string> = {
    neutral: colors.border.subtle,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
  };

  return (
    <AnimatedPresence visible={visible} family="standard" slideOffset={12}>
      <View
        testID={testID}
        accessibilityLiveRegion="polite"
        style={[
          styles.container,
          getElevationStyle('elevated', resolvedMode),
          {
            backgroundColor: colors.surfaceElevated,
            borderColor: borderColorByTone[tone],
            borderRadius: RADIUS.row,
            zIndex: Z_INDEX.toast,
          },
        ]}
      >
        <Icon
          name={iconByTone[tone]}
          size={20}
          tone={tone === 'neutral' ? 'accent' : tone}
        />
        <Text variant="label" tone="primary" style={styles.message}>
          {message}
        </Text>
        {actionLabel && onAction ? (
          <Pressable
            onPress={onAction}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            style={[styles.action, { minHeight: getMinTouchTarget() }]}
          >
            <Text variant="label" tone="accent">
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </AnimatedPresence>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderWidth: BORDER_WIDTH.thin,
  },
  message: {
    flex: 1,
    minWidth: 0,
  },
  action: {
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
  },
});
