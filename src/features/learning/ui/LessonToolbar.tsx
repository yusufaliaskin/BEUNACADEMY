import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import type { ThemeColors } from '@/design-system/tokens';

interface LessonToolbarProps {
  bookmarked: boolean;
  bookmarkBusy: boolean;
  highlightsCount: number;
  isCompactPhone: boolean;
  colors: ThemeColors;
  onToggleBookmark: () => void;
  onOpenHighlights: () => void;
  onOpenNotes: () => void;
  onOpenReport: () => void;
}

export const LessonToolbar = React.memo(function LessonToolbar({
  bookmarked,
  bookmarkBusy,
  highlightsCount,
  isCompactPhone,
  colors,
  onToggleBookmark,
  onOpenHighlights,
  onOpenNotes,
  onOpenReport,
}: LessonToolbarProps) {
  const surfaceBg = colors.surface ?? colors.surfaceElevated;
  const neutralText = colors.text.secondary;
  const brandSoftBg = colors.brand?.soft ?? colors.accent.subtle;
  const brandPrimary = colors.brand.primary;
  const hasHighlights = highlightsCount > 0;

  return (
    <View style={styles.actionToolbar}>
      <Pressable
        testID="lesson-bookmark-toggle"
        accessibilityRole="button"
        accessibilityLabel={bookmarked ? 'Kaydedildi' : 'Kaydet'}
        accessibilityState={{ selected: bookmarked, disabled: bookmarkBusy }}
        onPress={onToggleBookmark}
        disabled={bookmarkBusy}
        style={({ pressed }) => [
          styles.toolbarItem,
          isCompactPhone && styles.toolbarItemCompact,
          {
            backgroundColor: bookmarked ? colors.accent.subtle : surfaceBg,
            borderColor: bookmarked ? colors.accent.primary : colors.border.subtle,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        <Icon
          name={bookmarked ? 'bookmark' : 'bookmark-outline'}
          size={20}
          color={bookmarked ? colors.accent.primary : neutralText}
        />
        <Text
          variant="caption"
          numberOfLines={1}
          style={{ color: bookmarked ? colors.accent.primary : neutralText }}
        >
          {bookmarked ? 'Kaydedildi' : 'Kaydet'}
        </Text>
      </Pressable>
      <Pressable
        testID="lesson-highlights-toggle"
        accessibilityRole="button"
        accessibilityLabel={hasHighlights ? `Vurgular (${highlightsCount})` : 'Vurgular'}
        accessibilityState={{ selected: hasHighlights }}
        onPress={onOpenHighlights}
        style={({ pressed }) => [
          styles.toolbarItem,
          isCompactPhone && styles.toolbarItemCompact,
          {
            backgroundColor: hasHighlights ? brandSoftBg : surfaceBg,
            borderColor: hasHighlights ? brandPrimary : colors.border.subtle,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        <Icon
          name={hasHighlights ? 'color-fill' : 'color-fill-outline'}
          size={20}
          color={hasHighlights ? brandPrimary : neutralText}
        />
        <Text
          variant="caption"
          numberOfLines={1}
          style={{ color: hasHighlights ? brandPrimary : neutralText }}
        >
          {hasHighlights ? `Vurgu (${highlightsCount})` : 'Vurgular'}
        </Text>
      </Pressable>
      <Pressable
        testID="lesson-notes-toggle"
        accessibilityRole="button"
        accessibilityLabel="Notlar"
        onPress={onOpenNotes}
        style={({ pressed }) => [
          styles.toolbarItem,
          isCompactPhone && styles.toolbarItemCompact,
          {
            backgroundColor: surfaceBg,
            borderColor: colors.border.subtle,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        <Icon name="create-outline" size={20} color={neutralText} />
        <Text variant="caption" numberOfLines={1} style={{ color: neutralText }}>
          Notlar
        </Text>
      </Pressable>
      <Pressable
        testID="lesson-report-toggle"
        accessibilityRole="button"
        accessibilityLabel="Bildir"
        onPress={onOpenReport}
        style={({ pressed }) => [
          styles.toolbarItem,
          isCompactPhone && styles.toolbarItemCompact,
          {
            backgroundColor: surfaceBg,
            borderColor: colors.border.subtle,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        <Icon name="flag-outline" size={20} color={neutralText} />
        <Text variant="caption" numberOfLines={1} style={{ color: neutralText }}>
          Bildir
        </Text>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  actionToolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  toolbarItem: {
    flexGrow: 1,
    flexBasis: '22%',
    minWidth: 0,
    minHeight: getMinTouchTarget(),
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.control,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
  toolbarItemCompact: {
    flexBasis: '46%',
  },
});
