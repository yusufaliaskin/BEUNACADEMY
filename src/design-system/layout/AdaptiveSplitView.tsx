import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from './useWindowSizeClass';

export interface AdaptiveSplitViewProps {
  /** Primary list / syllabus / navigation pane */
  master: React.ReactNode;
  /** Secondary detail / lesson / preview pane */
  detail: React.ReactNode;
  /**
   * Which pane is displayed when collapsed into single-pane mode (Compact / short landscape).
   * Defaults to 'master'.
   */
  activePane?: 'master' | 'detail';
  /**
   * Minimum window breakpoint to show both panes side-by-side.
   * Defaults to 'expanded' (>= 840dp).
   */
  minBreakpoint?: 'medium' | 'expanded';
  /** Width of master pane on expanded/large screens (default 340dp). */
  masterWidth?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * V5 List-Detail two-pane helper for Expanded/Large windows (>= 840dp)
 * such as Syllabus + Lesson, Search List + Detail, or Profile List + Detail.
 * Automatically collapses to single-pane on compact or short-landscape (< 480dp height) windows.
 */
export function AdaptiveSplitView({
  master,
  detail,
  activePane = 'master',
  minBreakpoint = 'expanded',
  masterWidth = 340,
  style,
  testID,
}: AdaptiveSplitViewProps) {
  const { colors } = useTheme();
  const { isMediumOrLarger, supportsTwoPane, isShortLandscape } = useWindowSizeClass();

  const showTwoPane =
    minBreakpoint === 'medium'
      ? isMediumOrLarger && !isShortLandscape
      : supportsTwoPane;

  if (!showTwoPane) {
    return (
      <View testID={testID} style={[styles.singlePane, style]}>
        {activePane === 'detail' ? detail : master}
      </View>
    );
  }

  return (
    <View testID={testID} style={[styles.twoPane, style]}>
      <View
        testID={testID ? `${testID}-master` : 'adaptive-split-master'}
        style={[
          styles.masterPane,
          {
            width: masterWidth,
            borderRightColor: colors.divider,
          },
        ]}
      >
        {master}
      </View>
      <View
        testID={testID ? `${testID}-detail` : 'adaptive-split-detail'}
        style={styles.detailPane}
      >
        {detail}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  singlePane: {
    flex: 1,
  },
  twoPane: {
    flex: 1,
    flexDirection: 'row',
  },
  masterPane: {
    borderRightWidth: 1,
    flexShrink: 0,
  },
  detailPane: {
    flex: 1,
    minWidth: 0,
  },
});
