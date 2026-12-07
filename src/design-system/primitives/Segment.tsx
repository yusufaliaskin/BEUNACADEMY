import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import {
  BORDER_WIDTH,
  RADIUS,
  SPACING,
  getElevationStyle,
  getMinTouchTarget,
} from '@/design-system/tokens';
import { Text } from './Text';

export interface SegmentOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export interface SegmentProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  testID?: string;
}

/** Above this count, equal-width cells make Turkish labels unreadable. */
const SCROLLABLE_OPTION_THRESHOLD = 4;

export function Segment<T extends string>({
  options,
  value,
  onChange,
  testID,
}: SegmentProps<T>) {
  const { colors, resolvedMode } = useTheme();
  const minTarget = getMinTouchTarget();
  const isDark = resolvedMode === 'dark';
  const trackBackground = isDark ? colors.canvas : colors.surfaceMuted;
  const selectedBackground = isDark ? colors.surfaceElevated : colors.surface;
  const selectedBorder = isDark ? colors.border.strong : colors.border.subtle;
  const activeElevation = getElevationStyle('subtle', resolvedMode);
  const scrollable = options.length > SCROLLABLE_OPTION_THRESHOLD;

  const track = (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        styles.container,
        {
          backgroundColor: trackBackground,
          borderRadius: RADIUS.control,
          borderColor: colors.border.subtle,
        },
      ]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            style={({ pressed }) => [
              styles.option,
              scrollable ? styles.optionIntrinsic : styles.optionFlex,
              selected ? activeElevation : null,
              {
                minHeight: minTarget,
                borderRadius: RADIUS.control - 2,
                backgroundColor: selected ? selectedBackground : 'transparent',
                borderWidth: selected ? BORDER_WIDTH.thin : 0,
                borderColor: selected ? selectedBorder : 'transparent',
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text
              variant="label"
              tone={selected ? 'primary' : 'secondary'}
              numberOfLines={scrollable ? 1 : 2}
              style={[
                styles.optionLabel,
                selected ? styles.optionLabelSelected : styles.optionLabelIdle,
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  if (!scrollable) return track;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator
      style={{ height: minTarget + SPACING.xs * 2, flexGrow: 0 }}
      contentContainerStyle={styles.scrollContent}
    >
      {track}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    padding: SPACING.xs,
    borderWidth: BORDER_WIDTH.thin,
    gap: SPACING.xs,
  },
  scrollContent: {
    paddingRight: SPACING.md,
    alignItems: 'center',
  },
  option: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
  },
  optionFlex: {
    flex: 1,
  },
  optionIntrinsic: {
    paddingHorizontal: SPACING.md,
  },
  optionLabel: {
    textAlign: 'center',
  },
  optionLabelSelected: {
    fontWeight: '700',
  },
  optionLabelIdle: {
    fontWeight: '500',
  },
});
