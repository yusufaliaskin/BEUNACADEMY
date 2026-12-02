import React, { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { BackButton } from './BackButton';
import { Text } from './Text';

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
  style,
  testID,
}: HeaderProps) {
  const minTarget = getMinTouchTarget();
  const leadingContent = showBack ? <BackButton onPress={onBack} /> : leftSlot;
  // Titles are boxed to two lines. The char-count heuristic is only the initial
  // guess; a real text measurement upgrades long titles to the smaller variant.
  const [measuredLong, setMeasuredLong] = useState<boolean | null>(null);
  const titleVariant =
    measuredLong ?? title.length > 34 ? 'sectionTitle' : 'pageTitle';

  if (centerTitle) {
    const sideClearance = minTarget + SPACING.md;
    return (
      <View testID={testID} style={[styles.container, styles.centeredContainer, { minHeight: minTarget }, style]}>
        <View style={styles.sideSlot}>{leadingContent}</View>
        <View
          pointerEvents="none"
          testID={testID ? `${testID}-centered-title` : 'header-centered-title'}
          style={[
            styles.centeredTitleOverlay,
            { left: sideClearance, right: sideClearance },
          ]}
        >
          <Text variant="sectionTitle" align="center" numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="caption" tone="secondary" align="center" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View style={[styles.sideSlot, styles.rightRow]}>{rightSlot}</View>
      </View>
    );
  }

  return (
    <View testID={testID} style={[styles.container, style]}>
      <View style={styles.leftRow}>
        {leadingContent}
        <View style={styles.titleBlock}>
          <Text
            variant={titleVariant}
            numberOfLines={2}
            onTextLayout={(event) => {
              if (measuredLong !== true && event.nativeEvent.lines.length > 2) {
                setMeasuredLong(true);
              }
            }}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text variant="caption" tone="secondary" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      {rightSlot ? <View style={styles.rightRow}>{rightSlot}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  centeredContainer: {
    position: 'relative',
  },
  sideSlot: {
    minWidth: 44,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 1,
  },
  centeredTitleOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  leftRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING.xs,
  },
});
