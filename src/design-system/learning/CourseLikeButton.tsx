import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { triggerLightHaptic } from '@/services/device/deviceCapabilities';
import { useTheme } from '@/providers/ThemeProvider';
import { SPRING_PRESETS, createTimingConfig, useMotionConfig } from '@/design-system/motion';
import { Icon } from '../primitives/Icon';
import { Text } from '../primitives/Text';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '../tokens';

export interface CourseLikeButtonProps {
  readonly liked: boolean;
  readonly count: number;
  readonly onPress: () => void;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly testID?: string;
}

export function CourseLikeButton({ liked, count, onPress, busy = false, disabled = false, testID }: CourseLikeButtonProps) {
  const { colors } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const minTarget = getMinTouchTarget();
  const scale = useSharedValue(1);
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  useEffect(() => {
    return () => cancelAnimation(scale);
  }, [scale]);

  const handlePress = () => {
    if (disabled) return;
    if (!reduceMotion) {
      cancelAnimation(scale);
      scale.set(withSequence(
        withTiming(1.16, createTimingConfig('press', 'decelerate')),
        withSpring(1, SPRING_PRESETS.button),
      ));
    }
    void triggerLightHaptic();
    onPress();
  };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={disabled ? `${count} beğeni` : liked ? `Beğeniyi kaldır, ${count} beğeni` : `Beğen, ${count} beğeni`}
      accessibilityState={{ selected: liked, disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.touchWrap,
        {
          minHeight: Math.max(45, minTarget),
          minWidth: Math.max(45, minTarget),
          opacity: busy ? 0.6 : disabled ? 0.72 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.pill,
          {
            backgroundColor: liked ? colors.accent.subtle : colors.surfaceElevated,
            borderColor: liked ? colors.accent.primary : colors.border.subtle,
          },
        ]}
      >
        <Animated.View style={iconStyle}>
          <Icon
            name={liked ? 'heart' : 'heart-outline'}
            size={14}
            color={liked ? colors.accent.primary : colors.text.secondary}
          />
        </Animated.View>
        <View style={styles.countWrap}>
          <Text variant="metadata" tone={liked ? 'accent' : 'secondary'} tabular>{count}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touchWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pill: {
    height: 28,
    minWidth: 44,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.thin,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  countWrap: {
    minWidth: 10,
  },
});
