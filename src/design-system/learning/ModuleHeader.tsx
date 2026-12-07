import React from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Icon } from '@/design-system/primitives/Icon';
import { Text } from '@/design-system/primitives/Text';

export interface ModuleHeaderProps {
  index: number;
  title: string;
  lessonCount?: number;
  expanded: boolean;
  onToggle: () => void;
  /** Shared accordion progress drives the chevron rotation. */
  chevronStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

export function ModuleHeader({
  index,
  title,
  lessonCount,
  expanded,
  onToggle,
  chevronStyle,
  testID,
}: ModuleHeaderProps) {
  const { colors } = useTheme();

  return (
    <Pressable
      testID={testID}
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={Platform.OS === 'web' ? undefined : `${index}. ${title}`}
      accessibilityState={{ expanded }}
      style={({ pressed }) => [
        styles.row,
        {
          minHeight: Math.max(56, getMinTouchTarget()),
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.border.subtle,
          borderRadius: RADIUS.row,
          opacity: pressed ? 0.88 : 1,
        },
      ]}
    >
      <View style={[styles.indexBadge, { backgroundColor: colors.surface }]}>
        <Text variant="label" tone="accent" tabular>
          {index}
        </Text>
      </View>
      <View style={styles.body}>
        <Text variant="cardTitle" numberOfLines={2} ellipsizeMode="tail">
          {title}
        </Text>
        {typeof lessonCount === 'number' ? (
          <Text variant="metadata" tone="secondary" tabular>
            {TR_STRINGS.learning.lessonsCount(lessonCount)}
          </Text>
        ) : null}
      </View>
      <Animated.View style={chevronStyle}>
        <Icon name="chevron-down" size={20} tone="secondary" />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderWidth: 1,
    gap: SPACING.md,
  },
  indexBadge: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
