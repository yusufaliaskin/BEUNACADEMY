import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Icon } from './Icon';
import { Text } from './Text';

export interface OfflineBannerProps {
  visible: boolean;
  message?: string;
  testID?: string;
}

export function OfflineBanner({
  visible,
  message = TR_STRINGS.common.offlineBanner,
  testID,
}: OfflineBannerProps) {
  const { colors } = useTheme();
  if (!visible) return null;

  return (
    <View
      testID={testID}
      accessibilityRole="alert"
      style={[
        styles.banner,
        {
          backgroundColor: colors.warningSubtle,
          borderColor: colors.warning,
          borderRadius: RADIUS.md,
        },
      ]}
    >
      <Icon name="cloud-offline-outline" size={18} tone="warning" />
      <Text variant="caption" tone="warning" style={styles.text}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderWidth: 1,
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
});
