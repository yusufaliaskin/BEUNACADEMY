import React, { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import type { BottomTabBarProps } from 'expo-router/tabs';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { Icon, Text } from '@/design-system/primitives';
import { ELEVATION, RADIUS, SPACING, Z_INDEX } from '@/design-system/tokens';
import { useInterruptibleSpring } from '@/design-system/motion';
import { GlassSurface } from './GlassSurface';
import { BEUN_TABS, getTabDisplayLabel, type BeunTabDefinition } from './tabsConfig';
import { FLOATING_TAB_BAR_BOTTOM_OFFSET, FLOATING_TAB_BAR_HEIGHT } from './useTabBarInset';

interface TabFrame {
  x: number;
  width: number;
}

export interface FloatingCapsuleTabBarProps extends BottomTabBarProps {
  /**
   * Controls whether native AGSL refraction is opted in.
   * Defaults to false until physical device verification clears REFRACTION_DEVICE_PENDING.
   */
  glassEnabled?: boolean;
}

export function FloatingCapsuleTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  glassEnabled = false,
}: FloatingCapsuleTabBarProps) {
  const { colors, resolvedMode } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: viewportWidth, fontScale, isShortLandscape } = useWindowSizeClass();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [capsuleWidth, setCapsuleWidth] = useState(
    Math.max(280, viewportWidth - SPACING.lg * 2),
  );
  const [tabFrames, setTabFrames] = useState<Record<number, TabFrame>>({});
  const [focusedTab, setFocusedTab] = useState<number | null>(null);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const routeCount = Math.max(1, state.routes.length);
  const lensInset = SPACING.sm;
  const innerWidth = Math.max(0, capsuleWidth - lensInset * 2);
  const fallbackTabWidth = innerWidth / routeCount;
  const activeFrame = tabFrames[state.index];
  const targetLensX = activeFrame ? activeFrame.x : lensInset + state.index * fallbackTabWidth;
  const targetLensWidth = activeFrame ? activeFrame.width : fallbackTabWidth;

  const { sharedValue: lensX } = useInterruptibleSpring(targetLensX, {
    preset: 'activeLens',
  });
  const { sharedValue: lensWidth } = useInterruptibleSpring(targetLensWidth, {
    preset: 'activeLens',
  });

  const lensBaseWidth = Math.max(44, fallbackTabWidth);
  const lensAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: lensX.value },
      { scaleX: Math.max(44, lensWidth.value) / lensBaseWidth },
    ],
  }));

  const tabMap = useMemo(
    () => new Map<string, BeunTabDefinition>(BEUN_TABS.map((t) => [t.name, t])),
    [],
  );

  if (keyboardVisible) {
    return null;
  }

  const capsuleHeight = isShortLandscape ? 52 : FLOATING_TAB_BAR_HEIGHT;
  const lensHeight = capsuleHeight - lensInset * 2;
  const lensTint =
    resolvedMode === 'dark' ? 'rgba(255,123,134,0.16)' : 'rgba(181,18,36,0.10)';
  const shortLabels: Record<string, string> = {
    home: 'Ana',
    explore: 'Keşif',
    'my-learning': 'Öğren',
    saved: 'Kayıt',
    search: 'Ara',
  };

  const handleCapsuleLayout = (event: LayoutChangeEvent) => {
    const measuredWidth = event.nativeEvent.layout.width;
    if (measuredWidth > 0 && Math.abs(measuredWidth - capsuleWidth) > 0.5) {
      setCapsuleWidth(measuredWidth);
    }
  };

  const handleTabLayout = (index: number, event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout;
    setTabFrames((prev) => {
      const current = prev[index];
      if (current && Math.abs(current.x - x) < 0.5 && Math.abs(current.width - width) < 0.5) {
        return prev;
      }
      return { ...prev, [index]: { x, width } };
    });
  };

  return (
    <View
      testID="beun-tab-bar"
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          paddingBottom: Math.max(
            insets.bottom,
            isShortLandscape ? SPACING.xs : FLOATING_TAB_BAR_BOTTOM_OFFSET,
          ),
          paddingHorizontal: viewportWidth < 360 ? SPACING.md : SPACING.lg,
        },
      ]}
    >
      <GlassSurface
        enabled={glassEnabled}
        cornerRadius={RADIUS.pill}
        lensRect={{
          x: targetLensX,
          y: lensInset,
          width: targetLensWidth,
          height: lensHeight,
          cornerRadius: RADIUS.pill,
        }}
        style={[
          styles.capsule,
          ELEVATION.elevated,
          {
            height: capsuleHeight,
            borderColor: colors.border.subtle,
          },
        ]}
      >
        <View
          accessibilityRole="tablist"
          onLayout={handleCapsuleLayout}
          style={styles.tabRow}
        >
          <Animated.View
            pointerEvents="none"
            testID="beun-tab-bar-lens"
            style={[
              styles.activeLens,
              {
                height: lensHeight,
                width: lensBaseWidth,
                transformOrigin: 'left',
                backgroundColor: lensTint,
              },
              lensAnimatedStyle,
            ]}
          />

          {state.routes.map((route, index) => {
            const descriptor = descriptors[route.key];
            const options = descriptor?.options;
            const isFocused = state.index === index;
            const tabDef = tabMap.get(route.name);

            const displayLabel = tabDef
              ? getTabDisplayLabel(tabDef, viewportWidth)
              : options?.title ?? route.name;
            // Narrow phones and 200% text cannot fit the full Turkish labels in one
            // line; the full name stays available to assistive technology below.
            const useShortLabel =
              viewportWidth < 360 || (fontScale >= 1.8 && viewportWidth < 440);
            const renderedLabel = useShortLabel
              ? shortLabels[route.name] ?? displayLabel
              : displayLabel;
            const accessibilityLabel =
              options?.tabBarAccessibilityLabel ??
              tabDef?.accessibilityLabel ??
              displayLabel;

            const iconName = tabDef
              ? isFocused
                ? tabDef.icon.selected
                : tabDef.icon.default
              : 'ellipse-outline';

            const onPress = () => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });

              if (!isFocused && !event.defaultPrevented) {
                navigateToTab(route.key);
              }
            };

            const onLongPress = () => {
              emitter.emit({
                type: 'tabLongPress',
                target: route.key,
              });
            };

            return (
              <Pressable
                key={route.key}
                testID={`tab-item-${route.name}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: isFocused }}
                accessibilityLabel={accessibilityLabel}
                focusable
                onFocus={() => setFocusedTab(index)}
                onBlur={() => setFocusedTab((current) => (current === index ? null : current))}
                onLayout={(e) => handleTabLayout(index, e)}
                onPress={onPress}
                onLongPress={onLongPress}
                style={[
                  styles.tabItem,
                  focusedTab === index &&
                    !isFocused && {
                      borderColor: colors.accent.primary,
                      borderWidth: 2,
                      borderRadius: RADIUS.pill,
                    },
                ]}
              >
                {fontScale < 1.8 ? (
                  <Icon
                    name={iconName}
                    size={20}
                    color={isFocused ? colors.accent.primary : colors.text.secondary}
                  />
                ) : null}
                <Text
                  variant="caption"
                  numberOfLines={1}
                  maxFontSizeMultiplier={2}
                  style={[
                    styles.tabLabel,
                    {
                      fontSize: viewportWidth < 440 ? 10 : 11,
                      color: isFocused ? colors.accent.primary : colors.text.secondary,
                      fontWeight: isFocused ? '700' : '500',
                    },
                  ]}
                >
                  {renderedLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: Z_INDEX.floatingNav,
    alignItems: 'center',
  },
  capsule: {
    width: '100%',
    maxWidth: 520,
    height: FLOATING_TAB_BAR_HEIGHT,
  },
  tabRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    position: 'relative',
  },
  activeLens: {
    position: 'absolute',
    left: 0,
    top: SPACING.sm,
    borderRadius: RADIUS.pill,
  },
  tabItem: {
    flex: 1,
    minHeight: Platform.OS === 'ios' ? 44 : 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
  },
});
