import React, { useEffect, useState } from 'react';
import { Animated as RNAnimated, Pressable, StyleSheet, View } from 'react-native';
import { triggerLightHaptic } from '@/services/device/deviceCapabilities';
import { useTheme } from '@/providers/ThemeProvider';
import { useMotionConfig } from '@/design-system/motion';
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
  const { reduceMotion, durationFor } = useMotionConfig();
  const minTarget = getMinTouchTarget();
  const [scale] = useState(() => new RNAnimated.Value(1));

  useEffect(() => {
    return () => {
      scale.stopAnimation();
    };
  }, [scale]);

  const handlePress = () => {
    if (disabled) return;
    if (!reduceMotion) {
      scale.stopAnimation();
      RNAnimated.sequence([
        RNAnimated.timing(scale, { toValue: 1.16, duration: durationFor('press'), useNativeDriver: true }),
        RNAnimated.spring(scale, { toValue: 1, friction: 6, tension: 180, useNativeDriver: true }),
      ]).start();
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
          minHeight: minTarget,
          minWidth: minTarget,
          opacity: busy ? 0.6 : disabled ? 0.72 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.pill,
          {
            backgroundColor: liked ? colors.brand.redSoft : colors.surfaceElevated,
            borderColor: liked ? colors.accent.primary : colors.border.subtle,
          },
        ]}
      >
        <RNAnimated.View style={{ transform: [{ scale }] }}>
          <Icon
            name={liked ? 'heart' : 'heart-outline'}
            size={14}
            color={liked ? colors.accent.primary : colors.text.secondary}
          />
        </RNAnimated.View>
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
