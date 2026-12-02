import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useMotionConfig } from '@/design-system/motion';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Text } from './Text';

export interface SwitchProps {
  label: string;
  description?: string;
  value: boolean;
  onValueChange?: (next: boolean) => void;
  disabled?: boolean;
  testID?: string;
}

export function Switch({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
  testID,
}: SwitchProps) {
  const { colors } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const minTarget = getMinTouchTarget();
  const progress = useSharedValue(value ? 1 : 0);

  useEffect(() => {
    if (reduceMotion) {
      // Reduce Motion: the thumb lands on its final position without travel.
      progress.value = value ? 1 : 0;
      return;
    }
    progress.value = withSpring(value ? 1 : 0, { damping: 18, stiffness: 240, mass: 0.7 });
  }, [progress, reduceMotion, value]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * 20 }],
  }));

  return (
    <View style={[styles.row, { minHeight: minTarget }]}>
      <View style={styles.textBlock}>
        <Text variant="body" tone={disabled ? 'muted' : 'primary'}>
          {label}
        </Text>
        {description ? (
          <Text variant="caption" tone="secondary">
            {description}
          </Text>
        ) : null}
      </View>
      <Pressable
        testID={testID}
        onPress={() => onValueChange?.(!value)}
        disabled={disabled}
        hitSlop={8}
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityState={{ checked: value, disabled }}
        aria-checked={value}
        style={[
          styles.track,
          {
            backgroundColor: value ? colors.accent.primary : colors.border.strong,
            opacity: disabled ? 0.5 : 1,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.thumb,
            { backgroundColor: colors.surface, borderColor: colors.border.subtle },
            thumbStyle,
          ]}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  textBlock: {
    flex: 1,
    gap: 2,
  },
  track: {
    width: 48,
    height: 28,
    borderRadius: RADIUS.pill,
    padding: 2,
    justifyContent: 'center',
  },
  thumb: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
  },
});
