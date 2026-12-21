import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { usePressMotion } from '@/design-system/motion';
import {
  BORDER_WIDTH,
  LAYOUT_SPACING,
  RADIUS,
  getElevationStyle,
  getMinTouchTarget,
} from '@/design-system/tokens';
import { Icon, type IconName } from '@/design-system/primitives/Icon';
import { getFocusRingStyle, useFocusRing } from '@/design-system/primitives/focusRing';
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
  const { colors, resolvedMode, fontScale } = useTheme();
  const press = usePressMotion({ disabled: !onPress });
  const { focused, focusRingProps } = useFocusRing();
  const subject = getSubjectVisual(title);
  const resolvedIcon = icon ?? subject.icon;
  const accentColor = colors.accent.primary;
  const iconSurface = colors.accent.subtle;
  const cardHeight = Math.round(112 + Math.max(0, fontScale - 1) * 28);

  return (
    <Animated.View style={[styles.outer, press.animatedStyle]}>
      <Pressable
        testID={testID}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        {...focusRingProps}
        accessibilityRole="button"
        accessibilityLabel={Platform.OS === 'web' ? undefined : title}
        accessibilityState={{ selected }}
        style={[
          styles.card,
          getElevationStyle('subtle', resolvedMode),
          {
            minHeight: Math.max(cardHeight, getMinTouchTarget()),
            borderRadius: RADIUS.row,
            backgroundColor: selected ? colors.accent.subtle : colors.surface,
            borderColor: selected || focused ? colors.focus : colors.border.subtle,
          },
          getFocusRingStyle(colors.focus, focused, -2),
        ]}
      >
        <View style={[styles.iconBox, { backgroundColor: iconSurface }]}>
          <Icon name={resolvedIcon} size={22} color={accentColor} />
        </View>
        <View style={styles.textBlock}>
          <Text variant="label" align="center" numberOfLines={2} ellipsizeMode="tail">
            {title}
          </Text>
          {typeof courseCount === 'number' ? (
            <Text variant="metadata" tone="secondary" align="center" tabular>
              {`${courseCount} kurs`}
            </Text>
          ) : null}
        </View>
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
    paddingHorizontal: LAYOUT_SPACING.cardPaddingCompact,
    paddingVertical: LAYOUT_SPACING.cardPaddingCompact,
    gap: LAYOUT_SPACING.cardGap,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBlock: {
    width: '100%',
    alignItems: 'center',
    gap: 2,
  },
});
