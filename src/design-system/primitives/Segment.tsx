import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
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
  /** Reflow options onto additional rows when space is limited. */
  wrap?: boolean;
}

/** Above this count, equal-width cells make Turkish labels unreadable. */
const SCROLLABLE_OPTION_THRESHOLD = 4;

export function Segment<T extends string>({
  options,
  value,
  onChange,
  testID,
  wrap = false,
}: SegmentProps<T>) {
  const { colors, resolvedMode } = useTheme();
  const minTarget = getMinTouchTarget();
  const { width, fontScale } = useWindowSizeClass();
  const isDark = resolvedMode === 'dark';
  const trackBackground = isDark ? colors.canvas : colors.surfaceMuted;
  const selectedBackground = isDark ? colors.surfaceElevated : colors.surface;
  const selectedBorder = isDark ? colors.border.strong : colors.border.subtle;
  const activeElevation = getElevationStyle('subtle', resolvedMode);
  const scrollable = !wrap && (options.length > SCROLLABLE_OPTION_THRESHOLD ||
    (options.length >= 3 && (width < 400 || fontScale > 1.3)));

  const track = (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        styles.container,
        wrap && styles.wrap,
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
            {...(Platform.OS === 'web' ? { 'aria-selected': selected } : {})}
            style={({ pressed }) => [
              styles.option,
              scrollable || wrap ? styles.optionIntrinsic : styles.optionFlex,
              wrap && styles.wrappingOption,
              selected ? activeElevation : null,
              {
                minHeight: minTarget,
                minWidth: minTarget,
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
              numberOfLines={wrap ? undefined : scrollable ? 1 : 2}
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
      style={{ flexGrow: 0 }}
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
  wrap: { flexWrap: 'wrap' },
  wrappingOption: { flexGrow: 1, flexShrink: 1, maxWidth: '100%' },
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
