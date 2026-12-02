import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { ELEVATION, RADIUS, SPACING } from '@/design-system/tokens';

export interface CardProps {
  children: React.ReactNode;
  onPress?: () => void;
  elevated?: boolean;
  padded?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function Card({
  children,
  onPress,
  elevated = false,
  padded = true,
  accessibilityLabel,
  testID,
  style,
}: CardProps) {
  const { colors } = useTheme();

  const baseStyle: ViewStyle = {
    backgroundColor: elevated ? colors.surfaceElevated : colors.surface,
    borderColor: colors.border.subtle,
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: padded ? SPACING.lg : 0,
    ...(elevated ? ELEVATION.card : ELEVATION.subtle),
  };

  if (!onPress) {
    return (
      <View testID={testID} style={[baseStyle, style]}>
        {children}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        baseStyle,
        styles.pressable,
        { opacity: pressed ? 0.92 : 1 },
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressable: {
    overflow: 'hidden',
  },
});
