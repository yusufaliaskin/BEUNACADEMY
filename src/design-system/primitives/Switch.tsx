import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SPRING_PRESETS, useMotionConfig } from '@/design-system/motion';
import { useTheme } from '@/providers/ThemeProvider';
import {
  BORDER_WIDTH,
  BRAND_COLORS,
  ELEVATION,
  RADIUS,
  SPACING,
  getMinTouchTarget,
} from '@/design-system/tokens';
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
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const minTarget = getMinTouchTarget();
  const progress = useSharedValue(value ? 1 : 0);
  const isDark = resolvedMode === 'dark';

  useEffect(() => {
    cancelAnimation(progress);
    if (reduceMotion) {
      // Reduce Motion: the thumb lands on its final position without travel.
      progress.value = value ? 1 : 0;
      return;
    }
    progress.value = withSpring(value ? 1 : 0, SPRING_PRESETS.snappy);
  }, [progress, reduceMotion, value]);

  useEffect(() => {
    return () => {
      cancelAnimation(progress);
    };
  }, [progress]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * 20 }],
  }));

  const trackBackground = value ? colors.primaryAction.background : colors.border.strong;
  const trackBorder = value
    ? colors.primaryAction.background
    : isDark
      ? colors.text.muted
      : colors.border.strong;
  const thumbColor = colors.highContrast && value
    ? colors.primaryAction.foreground
    : BRAND_COLORS.white.source;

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
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityState={{ checked: value, disabled }}
        aria-checked={value}
        style={[
          styles.touchWrap,
          {
            minWidth: Math.max(48, minTarget),
            minHeight: minTarget,
          },
        ]}
      >
        <View
          style={[
            styles.track,
            {
              backgroundColor: trackBackground,
              borderColor: trackBorder,
              opacity: disabled ? 0.5 : 1,
            },
          ]}
        >
          <Animated.View
            style={[
              styles.thumb,
              ELEVATION.subtle,
              {
                backgroundColor: thumbColor,
                borderColor: value ? 'transparent' : colors.border.subtle,
              },
              thumbStyle,
            ]}
          />
        </View>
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
    minWidth: 0,
    gap: 2,
  },
  touchWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    width: 50,
    height: 30,
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.thin,
    padding: 2,
    justifyContent: 'center',
  },
  thumb: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: BORDER_WIDTH.hairline,
  },
});
