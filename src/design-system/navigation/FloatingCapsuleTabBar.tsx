import React, { useMemo, useState } from 'react';
import {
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
import { translateText, useLanguage } from '@/localization/languageStore';
import { Icon, Text } from '@/design-system/primitives';
import { getElevationStyle, RADIUS, SPACING, Z_INDEX } from '@/design-system/tokens';
import { useInterruptibleSpring } from '@/design-system/motion';
import { triggerLightHaptic } from '@/services/device/deviceCapabilities';
import { GlassSurface } from './GlassSurface';
import { BEUN_TABS, getTabDisplayLabel, type BeunTabDefinition } from './tabsConfig';
import {
  FLOATING_TAB_BAR_HEIGHT,
  getFloatingTabBarMetrics,
} from './useTabBarInset';

interface TabFrame {
  x: number;
  width: number;
}

interface LegacyTabNavigation {
  emit?: (event: {
    type: 'tabPress' | 'tabLongPress';
    target: string;
    canPreventDefault?: boolean;
  }) => { defaultPrevented?: boolean } | undefined;
  navigate?: (name: string, params?: object) => void;
}

export interface FloatingCapsuleTabBarProps extends BottomTabBarProps {
  /**
   * Controls whether native AGSL refraction is opted in.
   * Defaults to false until physical device verification clears REFRACTION_DEVICE_PENDING.
   */
  glassEnabled?: boolean;
  /**
   * Optional React Navigation fallback prop for compatibility when emitter/navigateToTab are not supplied.
   */
  navigation?: LegacyTabNavigation;
}

export function FloatingCapsuleTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets: propInsets,
  navigation,
  glassEnabled = false,
}: FloatingCapsuleTabBarProps) {
  const { colors, resolvedMode } = useTheme();
  const language = useLanguage();
  const safeAreaInsets = useSafeAreaInsets();
  const { width: viewportWidth, fontScale, isShortLandscape } = useWindowSizeClass();
  const [capsuleWidth, setCapsuleWidth] = useState(
    Math.max(280, viewportWidth - SPACING.lg * 2),
  );
  const [tabFrames, setTabFrames] = useState<Record<number, TabFrame>>({});
  const [focusedTab, setFocusedTab] = useState<number | null>(null);

  const effectiveBottomInset = Math.max(safeAreaInsets.bottom, propInsets?.bottom ?? 0);
  const geometry = getFloatingTabBarMetrics({
    safeBottomInset: effectiveBottomInset,
    isShortLandscape,
    isMediumOrLarger: false,
    os: Platform.OS,
  });

  const routeCount = Math.max(1, state.routes.length);
  const lensHorizontalInset = SPACING.sm;
  const lensVerticalInset = isShortLandscape ? SPACING.xs : 6;
  const innerWidth = Math.max(0, capsuleWidth - lensHorizontalInset * 2);
  const fallbackTabWidth = innerWidth / routeCount;
  const activeFrame = tabFrames[state.index];
  const targetLensX = activeFrame
    ? activeFrame.x
    : lensHorizontalInset + state.index * fallbackTabWidth;
  const targetLensWidth = activeFrame ? activeFrame.width : fallbackTabWidth;

  const { sharedValue: lensX } = useInterruptibleSpring(targetLensX, {
    preset: 'activeLens',
  });
  const { sharedValue: lensWidth } = useInterruptibleSpring(targetLensWidth, {
    preset: 'activeLens',
  });

  const lensAnimatedStyle = useAnimatedStyle(() => ({
    width: Math.max(44, lensWidth.value),
    transform: [{ translateX: lensX.value }],
  }));

  const tabMap = useMemo(
    () => new Map<string, BeunTabDefinition>(BEUN_TABS.map((t) => [t.name, t])),
    [],
  );

  // The tab bar is architectural: it is never conditionally unmounted. Android
  // `adjustResize` moves it above the keyboard, and a missed keyboardDidHide event
  // can therefore no longer remove navigation for the rest of the session.
  const capsuleHeight = geometry.capsuleHeight;
  const lensHeight = Math.max(40, capsuleHeight - lensVerticalInset * 2);
  const lensTint = colors.glass.activeLensTint;
  const lensBorder = colors.glass.activeLensBorder;
  const glassElevation = getElevationStyle('glass', resolvedMode);
  const bottomPadding = geometry.bottomPadding;
  const minTouchSize = Platform.OS === 'ios' ? 44 : 48;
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
          paddingBottom: bottomPadding,
          paddingHorizontal: viewportWidth < 360 ? SPACING.md : SPACING.lg,
        },
      ]}
    >
      {/* Elevation lives ONLY on this outer capsule shell, never on any inner overlay/sibling. */}
      <View
        style={[
          styles.capsuleShell,
          glassElevation,
          {
            height: capsuleHeight,
            borderRadius: RADIUS.pill,
            backgroundColor: colors.glass.fallback,
          },
        ]}
      >
        <GlassSurface
          enabled={glassEnabled}
          variant="capsule"
          cornerRadius={RADIUS.pill}
          lensRect={{
            x: targetLensX,
            y: lensVerticalInset,
            width: targetLensWidth,
            height: lensHeight,
            cornerRadius: RADIUS.pill,
          }}
          style={[
            styles.capsule,
            {
              height: capsuleHeight,
              borderColor: colors.glass.edge,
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
              aria-hidden
              testID="beun-tab-bar-lens"
              style={[
                styles.activeLens,
                {
                  top: lensVerticalInset,
                  height: lensHeight,
                  backgroundColor: lensTint,
                  borderColor: lensBorder,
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
              const visibleName = translateText(renderedLabel, language);
              const fullName = translateText(accessibilityLabel, language);
              const webName =
                fullName === visibleName || fullName.startsWith(`${visibleName} `)
                  ? fullName
                  : `${visibleName}, ${fullName}`;

              const iconName = tabDef
                ? isFocused
                  ? tabDef.icon.selected
                  : tabDef.icon.default
                : 'ellipse-outline';
              const itemColor = isFocused ? colors.accent.primary : colors.text.secondary;

              const onPress = () => {
                const event = emitter
                  ? emitter.emit({
                      type: 'tabPress',
                      target: route.key,
                      canPreventDefault: true,
                    })
                  : navigation?.emit?.({
                      type: 'tabPress',
                      target: route.key,
                      canPreventDefault: true,
                    }) ?? { defaultPrevented: false };

                if (!isFocused && !event?.defaultPrevented) {
                  void triggerLightHaptic();
                  if (navigateToTab) {
                    navigateToTab(route.key);
                  } else {
                    navigation?.navigate?.(route.name, route.params as object | undefined);
                  }
                }
              };

              const onLongPress = () => {
                if (emitter) {
                  emitter.emit({
                    type: 'tabLongPress',
                    target: route.key,
                  });
                } else {
                  navigation?.emit?.({
                    type: 'tabLongPress',
                    target: route.key,
                  });
                }
              };

              return (
                <Pressable
                  key={route.key}
                  testID={`tab-item-${route.name}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isFocused }}
                  accessibilityLabel={Platform.OS === 'web' ? webName : accessibilityLabel}
                  focusable
                  onFocus={() => setFocusedTab(index)}
                  onBlur={() => setFocusedTab((current) => (current === index ? null : current))}
                  onLayout={(e) => handleTabLayout(index, e)}
                  onPress={onPress}
                  onLongPress={onLongPress}
                  style={[
                    styles.tabItem,
                    {
                      minHeight: minTouchSize,
                      minWidth: minTouchSize,
                    },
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
                      testID={`tab-icon-${route.name}`}
                      name={iconName}
                      size={20}
                      color={itemColor}
                    />
                  ) : null}
                  <Text
                    testID={`tab-label-${route.name}`}
                    variant="caption"
                    numberOfLines={1}
                    maxFontSizeMultiplier={2}
                    style={[
                      styles.tabLabel,
                      {
                        fontSize: viewportWidth < 440 ? 10 : 11,
                        color: itemColor,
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
  capsuleShell: {
    width: '100%',
    maxWidth: 520,
    height: FLOATING_TAB_BAR_HEIGHT,
  },
  capsule: {
    width: '100%',
    height: FLOATING_TAB_BAR_HEIGHT,
    elevation: 0,
  },
  tabRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    position: 'relative',
    zIndex: 1,
    elevation: 0,
  },
  activeLens: {
    position: 'absolute',
    left: 0,
    top: 6,
    zIndex: 1,
    elevation: 0,
    borderRadius: RADIUS.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    minWidth: 48,
    minHeight: 48,
    zIndex: 2,
    elevation: 0,
    opacity: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
    includeFontPadding: false,
    opacity: 1,
  },
});
