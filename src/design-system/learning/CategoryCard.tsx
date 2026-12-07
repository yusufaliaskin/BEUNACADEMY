import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { usePressMotion } from '@/design-system/motion';
import {
  BORDER_WIDTH,
  LAYOUT_SPACING,
  RADIUS,
  SPACING,
  getElevationStyle,
  getMinTouchTarget,
} from '@/design-system/tokens';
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
  const { colors, resolvedMode } = useTheme();
  const press = usePressMotion({ disabled: !onPress });
  const subject = getSubjectVisual(title);
  const resolvedIcon = icon ?? subject.icon;
  const accentColor = subject.tone === 'red' ? colors.accent.primary : colors.accent.secondary;
  const iconSurface = subject.tone === 'red' ? colors.dangerSubtle : colors.accent.subtle;

  return (
    <Animated.View style={[styles.outer, press.animatedStyle]}>
      <Pressable
        testID={testID}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        accessibilityRole="button"
        accessibilityLabel={Platform.OS === 'web' ? undefined : title}
        accessibilityState={{ selected }}
        style={[
          styles.card,
          getElevationStyle('subtle', resolvedMode),
          {
            minHeight: Math.max(88, getMinTouchTarget()),
            borderRadius: RADIUS.row,
            backgroundColor: selected ? colors.accent.subtle : colors.surface,
            borderColor: selected ? colors.accent.primary : colors.border.subtle,
          },
        ]}
      >
        <View style={[styles.iconBox, { backgroundColor: iconSurface }]}>
          <Icon name={resolvedIcon} size={22} color={accentColor} />
        </View>
        <Text variant="label" numberOfLines={2} ellipsizeMode="tail">
          {title}
        </Text>
        {typeof courseCount === 'number' ? (
          <Text variant="metadata" tone="secondary" tabular>
            {`${courseCount} kurs`}
          </Text>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    minWidth: 0,
  },
  card: {
    flex: 1,
    borderWidth: BORDER_WIDTH.thin,
    padding: LAYOUT_SPACING.cardPaddingCompact,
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
