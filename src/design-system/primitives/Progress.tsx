import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { MOTION_DURATION, RADIUS, SPACING } from '@/design-system/tokens';
import { useMotionConfig } from '@/design-system/motion';
import { Text } from './Text';

export interface ProgressProps {
  /** Progress percentage from 0 to 100 */
  value: number;
  label?: string;
  showPercent?: boolean;
  height?: number;
  testID?: string;
}

export function Progress({
  value,
  label,
  showPercent = true,
  height = 8,
  testID,
}: ProgressProps) {
  const { colors } = useTheme();
  const clamped = Math.max(0, Math.min(100, value));
  const percentText = TR_STRINGS.learning.progressPercent(clamped);
  const { reduceMotion } = useMotionConfig();
  const progress = useSharedValue(clamped);

  useEffect(() => {
    progress.value = reduceMotion
      ? clamped
      : withTiming(clamped, {
          duration: MOTION_DURATION.progress.default,
          easing: Easing.out(Easing.cubic),
        });
  }, [clamped, progress, reduceMotion]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progress.value / 100 }],
  }));

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? percentText}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped) }}
      style={styles.container}
    >
      {label || showPercent ? (
        <View style={styles.header}>
          {label ? (
            <Text variant="caption" tone="secondary">
              {label}
            </Text>
          ) : (
            <View />
          )}
          {showPercent ? (
            <Text variant="caption" tone="secondary" tabular>
              {percentText}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View
        style={[
          styles.track,
          {
            height,
            borderRadius: RADIUS.pill,
            backgroundColor: colors.progress.track,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.fill,
            {
              borderRadius: RADIUS.pill,
              backgroundColor: clamped >= 100 ? colors.success : colors.progress.fill,
              transformOrigin: 'left',
            },
            fillStyle,
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.xs,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    width: '100%',
  },
});
