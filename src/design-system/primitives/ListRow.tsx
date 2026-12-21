import React from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Icon } from './Icon';
import { Text } from './Text';
import { getFocusRingStyle, useFocusRing } from './focusRing';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  titleTestID?: string;
  subtitleTestID?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  onPress,
  disabled = false,
  accessibilityLabel,
  titleTestID,
  subtitleTestID,
  testID,
  style,
}: ListRowProps) {
  const { colors } = useTheme();
  const minTarget = getMinTouchTarget();
  const { focused, focusRingProps } = useFocusRing();

  const content = (
    <View
      testID={!onPress ? testID : undefined}
      style={[styles.row, { minHeight: Math.max(52, minTarget) }, style]}
    >
      {leading ? <View style={styles.leading}>{leading}</View> : null}
      <View style={styles.body}>
        <Text
          variant="body"
          tone={disabled ? 'muted' : 'primary'}
          numberOfLines={2}
          ellipsizeMode="tail"
          testID={titleTestID}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            variant="caption"
            tone="secondary"
            numberOfLines={2}
            ellipsizeMode="tail"
            testID={subtitleTestID}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing || onPress ? (
        <View style={styles.trailing}>
          {trailing}
          {onPress ? <Icon name="chevron-forward" size={18} tone="muted" /> : null}
        </View>
      ) : null}
    </View>
  );

  if (!onPress) {
    return content;
  }

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (Platform.OS === 'web' ? undefined : title)}
      accessibilityState={{ disabled }}
      {...focusRingProps}
      style={({ pressed }) => [
        styles.pressable,
        {
          borderRadius: RADIUS.row,
          backgroundColor: pressed && !disabled ? colors.surfaceMuted : 'transparent',
        },
        getFocusRingStyle(colors.focus, focused),
      ]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressable: {
    overflow: 'hidden',
    // The focus ring reuses this border slot, so focusing never changes row geometry.
    borderWidth: BORDER_WIDTH.focus,
    borderColor: 'transparent',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    paddingHorizontal: SPACING.sm,
  },
  leading: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
});
