import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { ELEVATION, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Icon, type IconName } from '@/design-system/primitives/Icon';
import { Text } from '@/design-system/primitives/Text';
import { getSubjectVisual } from './subjectVisuals';

export interface CategoryCardProps {
  title: string;
  courseCount?: number | null;
  icon?: IconName;
  selected?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function CategoryCard({
  title,
  courseCount,
  icon,
  selected = false,
  onPress,
  testID,
}: CategoryCardProps) {
  const { colors } = useTheme();
  const subject = getSubjectVisual(title);
  const resolvedIcon = icon ?? subject.icon;
  const accentColor = subject.tone === 'red' ? colors.accent.primary : colors.accent.secondary;
  const iconSurface = subject.tone === 'red' ? colors.dangerSubtle : colors.accent.subtle;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.card,
        ELEVATION.subtle,
        {
          minHeight: Math.max(88, getMinTouchTarget()),
          borderRadius: RADIUS.row,
          backgroundColor: selected ? colors.accent.subtle : colors.surfaceMuted,
          opacity: pressed ? 0.88 : 1,
        },
      ]}
    >
      <View style={[styles.iconBox, { backgroundColor: iconSurface }]}>
        <Icon name={resolvedIcon} size={22} color={accentColor} />
      </View>
      <Text variant="label" numberOfLines={2}>
        {title}
      </Text>
      {typeof courseCount === 'number' ? (
        <Text variant="caption" tone="secondary" tabular>
          {courseCount} kurs
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    padding: SPACING.md,
    gap: SPACING.xs,
    justifyContent: 'space-between',
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
