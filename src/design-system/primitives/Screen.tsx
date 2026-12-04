import React from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { getScrollBottomPadding, SPACING } from '@/design-system/tokens';

export type ScreenMaxWidthPreset = 'content' | 'reading' | 'auth' | 'quiz' | 'none';

export interface ScreenProps {
  children: React.ReactNode;
  scroll?: boolean;
  edges?: readonly Edge[];
  horizontalPadding?: boolean;
  maxWidth?: ScreenMaxWidthPreset | number;
  tabBarHeight?: number;
  safeBottomInset?: number;
  contentStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Screen({
  children,
  scroll = false,
  edges = ['top', 'left', 'right'],
  horizontalPadding = true,
  maxWidth = 'content',
  tabBarHeight = 0,
  safeBottomInset = 0,
  contentStyle,
  style,
  testID,
}: ScreenProps) {
  const { colors } = useTheme();
  const metrics = useWindowSizeClass();
  const padX = horizontalPadding ? metrics.gutter : 0;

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

  return (
    <SafeAreaView
      testID={testID}
      edges={edges}
      style={[styles.safe, { backgroundColor: colors.canvas }, style]}
    >
      {scroll ? (
        <ScrollView
          tabIndex={0}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingHorizontal: padX,
              paddingBottom: getScrollBottomPadding(tabBarHeight, safeBottomInset),
              gap: metrics.isShortLandscape ? SPACING.md : SPACING.lg,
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
            { paddingHorizontal: padX },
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
