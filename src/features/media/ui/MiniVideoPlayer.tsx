import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AnimatedPresence } from '@/design-system/motion';
import { Icon, IconButton, Progress, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING, Z_INDEX, getElevationStyle, getMinTouchTarget } from '@/design-system/tokens';
import { formatMediaTime } from '@/features/learning/ui/learningUiHelpers';
import { useTheme } from '@/providers/ThemeProvider';

export interface MiniVideoPlayerProps {
  visible: boolean;
  title: string;
  isPlaying: boolean;
  positionSeconds?: number;
  durationSeconds?: number;
  bottomInset?: number;
  onTogglePlay: () => void;
  onExpand: () => void;
  onDismiss: () => void;
  testID?: string;
}

/**
 * Compact docked mini-player bar with expand, play/pause, and dismiss lifecycle controls.
 */
export function MiniVideoPlayer({
  visible,
  title,
  isPlaying,
  positionSeconds = 0,
  durationSeconds = 0,
  bottomInset = 0,
  onTogglePlay,
  onExpand,
  onDismiss,
  testID = 'mini-video-player',
}: MiniVideoPlayerProps) {
  const { colors, resolvedMode } = useTheme();
  const progressPercent =
    durationSeconds > 0 ? Math.min(100, (positionSeconds / durationSeconds) * 100) : 0;

  return (
    <AnimatedPresence visible={visible} family="sheet" slideOffset={16}>
      <View
        testID={testID}
        style={[
          styles.container,
          getElevationStyle('elevated', resolvedMode),
          {
            bottom: bottomInset + SPACING.md,
            backgroundColor: colors.surfaceElevated,
            borderColor: colors.border.subtle,
            borderRadius: RADIUS.row,
            zIndex: Z_INDEX.floatingNav,
          },
        ]}
      >
        {durationSeconds > 0 ? (
          <Progress value={progressPercent} showPercent={false} height={3} />
        ) : null}
        <View style={styles.row}>
          <Pressable
            testID="mini-video-expand-btn"
            onPress={onExpand}
            accessibilityRole="button"
            accessibilityLabel={`${title} videosunu büyüt`}
            style={styles.expandArea}
          >
            <View style={[styles.thumb, { backgroundColor: colors.accent.subtle }]}>
              <Icon name="videocam-outline" size={20} tone="accent" />
            </View>
            <View style={styles.meta}>
              <Text variant="label" numberOfLines={1}>
                {title}
              </Text>
              <Text variant="caption" tone="secondary" tabular>
                {durationSeconds > 0
                  ? `${formatMediaTime(positionSeconds)} / ${formatMediaTime(durationSeconds)}`
                  : isPlaying
                    ? 'Oynatılıyor'
                    : 'Duraklatıldı'}
              </Text>
            </View>
          </Pressable>

          <View style={styles.actions}>
            <IconButton
              testID="mini-video-toggle-play-btn"
              name={isPlaying ? 'pause' : 'play'}
              accessibilityLabel={isPlaying ? 'Duraklat' : 'Oynat'}
              variant="accent"
              onPress={onTogglePlay}
            />
            <IconButton
              testID="mini-video-dismiss-btn"
              name="close"
              accessibilityLabel="Mini oynatıcıyı kapat"
              onPress={onDismiss}
            />
          </View>
        </View>
      </View>
    </AnimatedPresence>
  );
}

const minTarget = getMinTouchTarget();

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    borderWidth: BORDER_WIDTH.thin,
    overflow: 'hidden',
    padding: SPACING.sm,
    gap: SPACING.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    minHeight: minTarget,
  },
  expandArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: minTarget,
  },
  thumb: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: {
    flex: 1,
    gap: 2,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
});
