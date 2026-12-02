import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Icon, type IconName } from '@/design-system/primitives/Icon';
import { Text } from '@/design-system/primitives/Text';

export interface MediaPlaceholderProps {
  aspectRatio?: number;
  icon?: IconName;
  label?: string;
  radius?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Semantic media placeholder (zero stock photos or bundled demo rasters).
 */
export function MediaPlaceholder({
  aspectRatio = 16 / 9,
  icon = 'school-outline',
  label,
  radius = RADIUS.md,
  style,
  testID,
}: MediaPlaceholderProps) {
  const { colors } = useTheme();

  return (
    <View
      testID={testID}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      style={[
        styles.container,
        {
          aspectRatio,
          borderRadius: radius,
          backgroundColor: colors.accent.subtle,
          borderColor: colors.border.subtle,
        },
        style,
      ]}
    >
      <Icon name={icon} size={28} tone="accent" />
      {label ? (
        <Text variant="caption" tone="accent" numberOfLines={1}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    borderWidth: 1,
    overflow: 'hidden',
  },
});
