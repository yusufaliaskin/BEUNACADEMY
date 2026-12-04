import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS } from '@/design-system/tokens';
import { Icon } from './Icon';

export interface AvatarProps {
  name: string;
  uri?: string | null;
  size?: number;
  testID?: string;
}

/**
 * Circular user avatar. Falls back to the standard empty-person glyph whenever no
 * image is available or the image fails to load, so a broken URL never leaves a
 * blank hole in the UI.
 */
export function Avatar({ name, uri, size = 40, testID }: AvatarProps) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  if (uri && !failed) {
    return (
      <Image
        testID={testID}
        source={{ uri }}
        accessibilityRole="image"
        accessibilityLabel={name}
        onError={() => setFailed(true)}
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
      <Icon
        name="person-outline"
        size={Math.max(16, Math.round(size * 0.52))}
        color={colors.accent.secondary}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    overflow: 'hidden',
  },
});
