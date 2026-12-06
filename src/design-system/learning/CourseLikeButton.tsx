import React, { useState } from 'react';
import { Animated as RNAnimated, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { triggerLightHaptic } from '@/services/device/deviceCapabilities';
import { useTheme } from '@/providers/ThemeProvider';
import { Icon } from '../primitives/Icon';
import { Text } from '../primitives/Text';
import { RADIUS, SPACING } from '../tokens';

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
  const reduceMotion = useReducedMotion();
  const [scale] = useState(() => new RNAnimated.Value(1));

  const handlePress = () => {
    if (disabled) return;
    if (!reduceMotion) {
      RNAnimated.sequence([
        RNAnimated.timing(scale, { toValue: 1.18, duration: 110, useNativeDriver: true }),
        RNAnimated.spring(scale, { toValue: 1, friction: 5, tension: 160, useNativeDriver: true }),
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
      hitSlop={8}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: colors.surfaceElevated,
          borderColor: liked ? colors.accent.primary : colors.border.subtle,
          opacity: busy ? 0.6 : disabled ? 0.72 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <RNAnimated.View style={{ transform: [{ scale }] }}>
        <Icon
          name={liked ? 'heart' : 'heart-outline'}
          size={16}
          color={liked ? colors.accent.primary : colors.text.secondary}
        />
      </RNAnimated.View>
      <View style={{ minWidth: 10 }}>
        <Text variant="caption" tone={liked ? 'accent' : 'secondary'} tabular>{count}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 34,
    minWidth: 34,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
});
