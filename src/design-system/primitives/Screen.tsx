import React, { useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaInsetsContext, SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { getHorizontalPadding, getScrollBottomPadding, SPACING } from '@/design-system/tokens';
import { getFocusRingStyle } from './focusRing';

export type ScreenMaxWidthPreset = 'content' | 'reading' | 'auth' | 'quiz' | 'none';

export interface ScreenProps {
  children: React.ReactNode;
  scroll?: boolean;
  edges?: readonly Edge[];
  horizontalPadding?: boolean;
  maxWidth?: ScreenMaxWidthPreset | number;
  tabBarHeight?: number;
  safeBottomInset?: number;
  /**
   * 'auto' (default): on Android edge-to-edge, stack screens that neither include the
   * 'bottom' edge nor pass explicit clearance (tabBarHeight/safeBottomInset) reserve the
   * system navigation bar inset. Tab screens that pass tabBarHeight are never double-padded.
   * 'none' opts out entirely.
   */
  bottomInset?: 'auto' | 'none';
  contentStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function resolveAutoBottomInset(input: {
  mode: 'auto' | 'none';
  os: string;
  edges: readonly Edge[];
  tabBarHeight: number;
  safeBottomInset: number;
  systemBottom: number;
}): number {
  if (input.mode === 'none' || input.os !== 'android') return 0;
  if (input.edges.includes('bottom')) return 0;
  if (input.tabBarHeight > 0 || input.safeBottomInset > 0) return 0;
  return Math.max(0, input.systemBottom);
}

export function Screen({
  children,
  scroll = false,
  edges = ['top', 'left', 'right'],
  horizontalPadding = true,
  maxWidth = 'content',
  tabBarHeight = 0,
  safeBottomInset = 0,
  bottomInset = 'auto',
  contentStyle,
  style,
  testID,
}: ScreenProps) {
  const { colors } = useTheme();
  const metrics = useWindowSizeClass();
  const [scrollFocused, setScrollFocused] = useState(false);
  // Context read (not the throwing hook) keeps Screen usable outside a SafeAreaProvider.
  const insets = React.useContext(SafeAreaInsetsContext);
  const padX = horizontalPadding ? getHorizontalPadding(metrics.width) : 0;

  const resolvedMaxWidth =
    maxWidth === 'none'
      ? undefined
      : maxWidth === 'reading'
        ? metrics.readingMaxWidth
        : maxWidth === 'auth'
          ? metrics.authFormMaxWidth
          : maxWidth === 'quiz'
            ? metrics.quizMaxWidth
            : maxWidth === 'content'
              ? metrics.contentMaxWidth
              : maxWidth;

  const adaptiveContainerStyle: ViewStyle | undefined = resolvedMaxWidth
    ? {
        width: '100%',
        maxWidth: resolvedMaxWidth,
        alignSelf: 'center',
      }
    : undefined;

  const sectionGap = metrics.isShortLandscape ? SPACING.md : SPACING.lg;
  const autoBottomInset = resolveAutoBottomInset({
    mode: bottomInset,
    os: Platform.OS,
    edges,
    tabBarHeight,
    safeBottomInset,
    systemBottom: insets?.bottom ?? 0,
  });
  const effectiveSafeBottom = safeBottomInset + autoBottomInset;
  const hasExplicitBottomClearance = tabBarHeight > 0 || effectiveSafeBottom > 0;
  const nonScrollBottomPadding = hasExplicitBottomClearance
    ? getScrollBottomPadding(tabBarHeight, effectiveSafeBottom)
    : 0;

  const scrollBottomPadding = getScrollBottomPadding(tabBarHeight, effectiveSafeBottom);
  const scrollIndicatorBottom = tabBarHeight + effectiveSafeBottom;

  return (
    <SafeAreaView
      testID={testID}
      edges={edges}
      style={[styles.safe, { backgroundColor: colors.canvas }, style]}
    >
      {scroll ? (
        <ScrollView
          tabIndex={Platform.OS === 'web' ? 0 : undefined}
          onFocus={(event) => {
            // Focus events bubble on web; only the scroll container itself owns this ring.
            const target = event as unknown as { target?: unknown; currentTarget?: unknown };
            if (target.target === undefined || target.target === target.currentTarget) {
              setScrollFocused(true);
            }
          }}
          onBlur={(event) => {
            const target = event as unknown as { target?: unknown; currentTarget?: unknown };
            if (target.target === undefined || target.target === target.currentTarget) {
              setScrollFocused(false);
            }
          }}
          style={
            Platform.OS === 'web'
              ? getFocusRingStyle(colors.focus, scrollFocused, -2)
              : undefined
          }
          keyboardShouldPersistTaps="handled"
          scrollIndicatorInsets={
            scrollIndicatorBottom > 0 ? { bottom: scrollIndicatorBottom } : undefined
          }
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingHorizontal: padX,
              paddingBottom: scrollBottomPadding,
              gap: sectionGap,
            },
            adaptiveContainerStyle,
            contentStyle,
          ]}
        >
          {children}
        </ScrollView>
      ) : (
        <View
          style={[
            styles.flex,
            {
              paddingHorizontal: padX,
              paddingBottom: nonScrollBottomPadding,
              gap: sectionGap,
            },
            adaptiveContainerStyle,
            contentStyle,
          ]}
        >
          {children}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
});
