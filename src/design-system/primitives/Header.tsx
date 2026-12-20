import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import {
  BORDER_WIDTH,
  LAYOUT_SPACING,
  SPACING,
  getMinTouchTarget,
} from '@/design-system/tokens';
import { BackButton } from './BackButton';
import { HeaderSlotIconVariantContext } from './IconButton';
import { Text } from './Text';

export type HeaderSurface = 'transparent' | 'canvas' | 'surface';

export interface HeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  leftSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
  /**
   * When true, centers title optically independent of left/right action slot widths.
   */
  centerTitle?: boolean;
  /**
   * Optional surface fill for sticky or elevated screen headers. Defaults to 'transparent'.
   */
  surface?: HeaderSurface;
  /**
   * Adds a subtle Apple-grade hairline bottom separator in Light and Dark themes.
   */
  bordered?: boolean;
  /**
   * Compact 48dp height mode for dense landscape or modal bars.
   */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Header({
  title,
  subtitle,
  showBack = false,
  onBack,
  leftSlot,
  rightSlot,
  centerTitle = false,
  surface = 'transparent',
  bordered = false,
  compact = false,
  style,
  testID,
}: HeaderProps) {
  const { colors } = useTheme();
  const { isNarrow } = useWindowSizeClass();
  const minTarget = getMinTouchTarget();
  const headerMinHeight = Math.max(
    compact ? LAYOUT_SPACING.headerHeightCompact : LAYOUT_SPACING.headerHeight,
    minTarget,
  );
  const hasLeading = Boolean(showBack || leftSlot);
  const hasTrailing = Boolean(rightSlot);
  const leadingContent = showBack ? <BackButton onPress={onBack} /> : leftSlot;
  // Titles are boxed cleanly. On narrow viewports (320dp) or when chrome slots occupy
  // width, step down cleanly so titles never collide or wrap into oversized 2-line stacks.
  const [measuredLongTitle, setMeasuredLongTitle] = useState<string | null>(null);
  const [leftWidth, setLeftWidth] = useState<number>(minTarget);
  const [rightWidth, setRightWidth] = useState<number>(minTarget);

  const measuredLong = measuredLongTitle === title ? true : null;
  const titleVariant =
    isNarrow && (hasLeading || hasTrailing)
      ? title.length > 20 || measuredLong === true
        ? 'cardTitle'
        : 'sectionTitle'
      : (measuredLong ?? ((title.length > 26 && (hasLeading || hasTrailing)) || title.length > 34))
        ? 'sectionTitle'
        : 'pageTitle';

  const surfaceStyle: ViewStyle = {
    backgroundColor:
      surface === 'canvas'
        ? colors.canvas
        : surface === 'surface'
          ? colors.surface
          : 'transparent',
    ...(bordered
      ? {
          borderBottomWidth: BORDER_WIDTH.hairline,
          borderBottomColor: colors.divider,
        }
      : null),
  };

  const handleLeftLayout = (event: LayoutChangeEvent) => {
    const w = Math.ceil(event.nativeEvent.layout.width);
    if (w > 0 && Math.abs(w - leftWidth) > 0.5) {
      setLeftWidth(w);
    }
  };

  const handleRightLayout = (event: LayoutChangeEvent) => {
    const w = Math.ceil(event.nativeEvent.layout.width);
    if (w > 0 && Math.abs(w - rightWidth) > 0.5) {
      setRightWidth(w);
    }
  };

  if (centerTitle) {
    const balancedSlotWidth = Math.max(48, minTarget, leftWidth, rightWidth);
    const hasSlots = hasLeading || hasTrailing;
    return (
      <HeaderSlotIconVariantContext.Provider value="surface">
        <View
          testID={testID}
          style={[
            styles.container,
            { minHeight: subtitle ? Math.max(headerMinHeight, 72) : headerMinHeight },
            surfaceStyle,
            style,
          ]}
        >
          {hasSlots ? <View testID={testID ? `${testID}-leading-slot` : undefined} style={[styles.sideSlot, { width: balancedSlotWidth, minHeight: minTarget }]}>
            <View onLayout={handleLeftLayout} style={styles.slotContent}>{leadingContent}</View>
          </View> : null}
          <View
            testID={testID ? `${testID}-centered-title` : 'header-centered-title'}
            style={[
              styles.centeredTitle,
            ]}
          >
            <Text
              accessibilityRole="header"
              variant={isNarrow ? 'cardTitle' : 'sectionTitle'}
              align="center"
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                variant="caption"
                tone="secondary"
                align="center"
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
          {hasSlots ? <View testID={testID ? `${testID}-trailing-slot` : undefined} style={[styles.sideSlot, styles.rightRow, { width: balancedSlotWidth, minHeight: minTarget }]}>
            <View onLayout={handleRightLayout} style={styles.slotContent}>{rightSlot}</View>
          </View> : null}
        </View>
      </HeaderSlotIconVariantContext.Provider>
    );
  }

  return (
    <HeaderSlotIconVariantContext.Provider value="surface">
      <View
        testID={testID}
        style={[
          styles.container,
          { minHeight: headerMinHeight },
          surfaceStyle,
          style,
        ]}
      >
        <View style={styles.leftRow}>
          {leadingContent}
          <View style={styles.titleBlock}>
            <Text
              accessibilityRole="header"
              variant={titleVariant}
              onTextLayout={(event) => {
                if (measuredLong !== true && event.nativeEvent.lines.length > 1) {
                  setMeasuredLongTitle(title);
                }
              }}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                variant="caption"
                tone="secondary"
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>
        {rightSlot ? <View style={styles.rightRow}>{rightSlot}</View> : null}
      </View>
    </HeaderSlotIconVariantContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  sideSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 1,
  },
  slotContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  centeredTitle: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  leftRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING.xs,
  },
});
