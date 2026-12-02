import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { IconName } from '@/design-system/primitives/Icon';
import { Icon, Text } from '@/design-system/primitives';
import { RADIUS } from '@/design-system/tokens';
import { useTheme } from '@/providers/ThemeProvider';
import { CourseCoverArt, coverMotifForIcon } from './CourseCoverArt';

export interface CourseCoverProps {
  readonly icon?: IconName;
  readonly label?: string | null;
  readonly tone?: 'blue' | 'red';
  readonly aspectRatio?: number;
  readonly radius?: number;
  readonly compact?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/**
 * Neutral branded fallback cover. Uses soft institutional tints instead of a
 * full navy block so course lists stay white-first and visually balanced.
 */
export function CourseCover({
  icon = 'school-outline',
  label,
  tone = 'blue',
  aspectRatio = 16 / 9,
  radius = RADIUS.md,
  compact = false,
  style,
  testID,
}: CourseCoverProps) {
  const { colors } = useTheme();
  const accentColor = tone === 'red' ? colors.accent.primary : colors.accent.secondary;
  const backgroundColor = tone === 'red' ? colors.dangerSubtle : colors.accent.subtle;

  return (
    <View
      testID={testID}
      accessibilityRole="image"
      accessibilityLabel={label ? `${label} kurs kapağı` : 'Kurs kapağı'}
      style={[
        styles.container,
        { aspectRatio, borderRadius: radius, backgroundColor },
        compact ? styles.containerCompact : null,
        style,
      ]}
    >
      {compact ? (
        <View
          pointerEvents="none"
          style={[
            styles.orb,
            {
              backgroundColor: accentColor,
              opacity: 0.08,
              width: 54,
              height: 54,
              borderRadius: 27,
            },
          ]}
        />
      ) : (
        <CourseCoverArt motif={coverMotifForIcon(icon)} accent={accentColor} />
      )}
      <View
        style={[
          styles.iconBubble,
          compact ? styles.iconBubbleCompact : null,
          { backgroundColor: colors.surface, borderColor: colors.border.subtle },
        ]}
      >
        <Icon name={icon} size={compact ? 22 : 34} color={accentColor} />
      </View>
      {label && !compact ? (
        <Text variant="label" numberOfLines={1} style={{ color: colors.text.primary }}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    overflow: 'hidden',
    alignItems: 'flex-start',
    justifyContent: 'flex-end',
    padding: 16,
    gap: 10,
  },
  containerCompact: {
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orb: {
    position: 'absolute',
    top: -52,
    right: -38,
  },
  iconBubble: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  iconBubbleCompact: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
});