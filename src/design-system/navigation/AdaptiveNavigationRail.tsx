import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import { BrandLogo, Icon, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { BEUN_TABS, type BeunTabName } from './tabsConfig';

export interface AdaptiveNavigationRailProps {
  activeTab: BeunTabName;
  onSelectTab: (tabName: BeunTabName) => void;
  testID?: string;
}

/**
 * Adaptive navigation rail (600-839dp medium or short landscape < 480dp height)
 * and sidebar (>=840dp expanded/large) preserving the exact 5 BEÜN Academy destinations.
 */
export function AdaptiveNavigationRail({
  activeTab,
  onSelectTab,
  testID = 'adaptive-nav-rail',
}: AdaptiveNavigationRailProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { navigationMode, isShortLandscape } = useWindowSizeClass();
  const { reduceMotion } = useMotionConfig();

  const isSidebar = navigationMode === 'sidebar';
  const railWidth = isSidebar ? 228 : 84;
  const activeBg = colors.accent.subtle;

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        styles.rail,
        {
          width: railWidth,
          paddingTop: Math.max(insets.top, isShortLandscape ? SPACING.sm : SPACING.lg),
          paddingBottom: Math.max(insets.bottom, isShortLandscape ? SPACING.sm : SPACING.lg),
          paddingLeft: Math.max(insets.left, SPACING.sm),
          paddingRight: SPACING.sm,
          gap: isShortLandscape ? SPACING.sm : SPACING.xl,
          backgroundColor: colors.surface,
          borderRightColor: colors.divider,
        },
      ]}
    >
      <View style={[styles.brandRow, !isSidebar && styles.brandRowCentered]}>
        <BrandLogo
          size={isSidebar ? 40 : isShortLandscape ? 28 : 34}
        />
      </View>

      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.items}
      >
        {BEUN_TABS.map((tab) => {
          const isSelected = activeTab === tab.name;
          return (
            <Pressable
              key={tab.name}
              testID={`rail-item-${tab.name}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={tab.accessibilityLabel}
              onPress={() => onSelectTab(tab.name)}
              style={({ pressed }) => [
                styles.item,
                isSidebar ? styles.itemExpanded : styles.itemCompact,
                {
                  backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
                },
              ]}
            >
              {isSelected ? (
                <Animated.View
                  pointerEvents="none"
                  entering={reduceMotion ? undefined : FadeIn.duration(180)}
                  exiting={reduceMotion ? undefined : FadeOut.duration(120)}
                  style={[StyleSheet.absoluteFill, styles.selectedTint, { backgroundColor: activeBg }]}
                />
              ) : null}
              <Icon
                name={isSelected ? tab.icon.selected : tab.icon.default}
                size={20}
                color={isSelected ? colors.accent.primary : colors.text.secondary}
              />
              <Text
                variant="caption"
                numberOfLines={1}
                style={[
                  isSidebar ? styles.labelExpanded : styles.labelCompact,
                  {
                    color: isSelected ? colors.accent.primary : colors.text.secondary,
                    fontWeight: isSelected ? '700' : '500',
                  },
                ]}
              >
                {isSidebar ? tab.label : tab.compactLabel}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  selectedTint: {
    borderRadius: RADIUS.row,
  },
  rail: {
    borderRightWidth: 1,
    gap: SPACING.xl,
  },
  brandRow: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    alignItems: 'flex-start',
  },
  brandRowCentered: {
    alignItems: 'center',
  },
  items: {
    gap: SPACING.xs,
  },
  item: {
    minHeight: 48,
    borderRadius: RADIUS.row,
  },
  itemCompact: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xs,
    paddingHorizontal: SPACING.xs,
    gap: 2,
  },
  itemExpanded: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    gap: SPACING.md,
  },
  labelCompact: {
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
  },
  labelExpanded: {
    fontSize: 14,
    lineHeight: 18,
    flex: 1,
  },
});
