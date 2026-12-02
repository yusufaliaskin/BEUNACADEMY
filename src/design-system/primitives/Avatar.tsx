import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS } from '@/design-system/tokens';
import { Text } from './Text';

export interface AvatarProps {
  name: string;
  uri?: string | null;
  size?: number;
  testID?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toLocaleUpperCase('tr-TR');
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toLocaleUpperCase('tr-TR');
}

export function Avatar({ name, uri, size = 40, testID }: AvatarProps) {
  const { colors } = useTheme();

  if (uri) {
    return (
      <Image
        testID={testID}
        source={{ uri }}
        accessibilityRole="image"
        accessibilityLabel={name}
        style={{
          width: size,
          height: size,
          borderRadius: RADIUS.pill,
          backgroundColor: colors.surfaceMuted,
        }}
      />
    );
  }

  return (
    <View
      testID={testID}
      accessibilityRole="image"
      accessibilityLabel={name}
      style={[
        styles.fallback,
        {
          width: size,
          height: size,
          borderRadius: RADIUS.pill,
          backgroundColor: colors.accent.subtle,
          borderColor: colors.border.subtle,
        },
      ]}
    >
      <Text
        variant="label"
        tone="accent"
        maxFontSizeMultiplier={1.2}
        style={{
          fontSize: Math.max(12, Math.round(size * 0.36)),
          lineHeight: Math.round(size * 0.44),
          letterSpacing: 0.5,
        }}
      >
        {getInitials(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
});
