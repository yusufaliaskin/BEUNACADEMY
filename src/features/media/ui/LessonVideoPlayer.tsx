import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  type AppStateStatus,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type AccessibilityActionEvent,
} from 'react-native';
import { VideoView, useVideoPlayer, type SubtitleTrack } from 'expo-video';
import type { LessonId } from '@/contracts/models';
import type { LearningRepository } from '@/contracts/repositories';
import { sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import { useVideoCheckpoint } from '@/features/learning/hooks/useLearning';
import { isStorageMediaUri, resolveStorageMediaUri } from '@/features/media/services/courseMedia';
import {
  formatMediaTime,
  getDefaultLearningRepo,
} from '@/features/learning/ui/learningUiHelpers';
import { Button, Card, Icon, IconButton, Text } from '@/design-system/primitives';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useTheme } from '@/providers/ThemeProvider';

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function sameSubtitleTrack(left: SubtitleTrack, right: SubtitleTrack) {
  if (left.id && right.id) return left.id === right.id;
  return left.language === right.language && left.label === right.label && left.name === right.name;
}

export interface LessonVideoPlayerProps {
  lessonId: LessonId;
  uri: string | null | undefined;
  learningRepo?: LearningRepository;
  initialPositionSeconds?: number;
  initialRevision?: number;
  initialPlaybackRate?: number;
  title?: string;
  caption?: string | null;
  onMinimize?: (state: { positionSeconds: number; isPlaying: boolean }) => void;
  onPlayingChange?: (isPlaying: boolean) => void;
  onPositionChange?: (positionSeconds: number) => void;
  trackProgress?: boolean;
  testID?: string;
}

function ActiveVideoPlayer({
  lessonId,
  safeUri,
  learningRepo,
  initialPositionSeconds = 0,
  initialRevision = 0,
  initialPlaybackRate = 1,
  title,
  caption,
  onMinimize,
  onPlayingChange,
  onPositionChange,
  trackProgress = true,
  refreshSource,
  testID,
}: Omit<LessonVideoPlayerProps, 'uri'> & { safeUri: string; refreshSource?: () => Promise<string | null> }) {
  const { colors } = useTheme();
  const appServices = useOptionalAppServices();
  const resolvedRepo = useMemo(
    () => learningRepo ?? appServices?.learning ?? getDefaultLearningRepo(),
    [learningRepo, appServices],
  );
  const videoViewRef = useRef<VideoView | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(Math.max(0, initialPositionSeconds));
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(
    Number.isFinite(initialPlaybackRate) && initialPlaybackRate >= 0.5 && initialPlaybackRate <= 2 ? initialPlaybackRate : 1,
  );
  const [playbackRateError, setPlaybackRateError] = useState<string | null>(null);
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[] | null>(null);
  const [activeSubtitleTrack, setActiveSubtitleTrack] = useState<SubtitleTrack | null>(null);
  const [subtitleError, setSubtitleError] = useState<string | null>(null);
  const [timelineWidth, setTimelineWidth] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBuffering, setIsBuffering] = useState(false);

  const lastPositionRef = useRef(Math.max(0, initialPositionSeconds));
  const isPlayingRef = useRef(false);
  const refreshingRef = useRef(false);
  const retryGenerationRef = useRef(0);
  const resumePositionRef = useRef<number | null>(null);
  const callbacksRef = useRef({ onPlayingChange, onPositionChange });

  useEffect(() => {
    callbacksRef.current = { onPlayingChange, onPositionChange };
  }, [onPlayingChange, onPositionChange]);

  const checkpoint = useVideoCheckpoint(resolvedRepo, lessonId, {
    enabled: trackProgress,
    initialRevision,
    serverRevision: initialRevision,
  });
  const checkpointRef = useRef(checkpoint);

  useEffect(() => {
    checkpointRef.current = checkpoint;
  }, [checkpoint]);

  const player = useVideoPlayer(safeUri, (instance) => {
    instance.timeUpdateEventInterval = 1;
    instance.audioMixingMode = 'auto';
    if (initialPositionSeconds > 0) {
      instance.currentTime = initialPositionSeconds;
    }
    if (Number.isFinite(initialPlaybackRate) && initialPlaybackRate >= 0.5 && initialPlaybackRate <= 2) {
      try {
        instance.playbackRate = initialPlaybackRate;
      } catch {
        // Player may reject the initial rate; the UI keeps the last valid value.
      }
    }
    if (Number.isFinite(instance.playbackRate)) {
      setPlaybackRate(instance.playbackRate);
    }
    setActiveSubtitleTrack(instance.subtitleTrack);
    if (instance.duration > 0) {
      setDuration(instance.duration);
    }
  });

  useEffect(() => {
    const subs = [
      player.addListener('playingChange', (payload) => {
        setIsPlaying(payload.isPlaying);
        isPlayingRef.current = payload.isPlaying;
        callbacksRef.current.onPlayingChange?.(payload.isPlaying);
        if (!payload.isPlaying) {
          void checkpointRef.current.flushNow(player.currentTime);
        }
      }),
      player.addListener('timeUpdate', (payload) => {
        if (!Number.isFinite(payload.currentTime)) return;
        const nextPos = Math.max(0, payload.currentTime);
        lastPositionRef.current = nextPos;
        setCurrentTime(nextPos);
        callbacksRef.current.onPositionChange?.(nextPos);
        checkpointRef.current.reportProgress(nextPos);
      }),
      player.addListener('sourceLoad', (payload) => {
        if (payload.duration > 0) {
          setDuration(payload.duration);
        }
        setErrorMessage(null);
        setSubtitleTracks(payload.availableSubtitleTracks);
        setActiveSubtitleTrack(player.subtitleTrack);
        setSubtitleError(null);
      }),
      player.addListener('availableSubtitleTracksChange', (payload) => {
        const nextTracks = payload.availableSubtitleTracks;
        setSubtitleTracks(nextTracks);
        setSubtitleError(null);
        setActiveSubtitleTrack((current) =>
          current && nextTracks.some((track) => sameSubtitleTrack(track, current)) ? current : null,
        );
      }),
      player.addListener('subtitleTrackChange', (payload) => {
        const nextTrack = payload.subtitleTrack;
        if (nextTrack && !player.availableSubtitleTracks.some((track) => sameSubtitleTrack(track, nextTrack))) {
          setActiveSubtitleTrack(null);
          return;
        }
        setActiveSubtitleTrack(nextTrack);
        setSubtitleError(null);
      }),
      player.addListener('playbackRateChange', (payload) => {
        if (!Number.isFinite(payload.playbackRate)) return;
        setPlaybackRate(payload.playbackRate);
        setPlaybackRateError(null);
      }),
      player.addListener('statusChange', (payload) => {
        setIsBuffering(payload.status === 'loading');
        if (payload.status === 'error') {
          setErrorMessage('Video yüklenirken bir hata oluştu.');
          setSubtitleTracks([]);
        } else if (payload.status === 'readyToPlay') {
          setErrorMessage(null);
          if (resumePositionRef.current !== null) {
            // Expo Video exposes currentTime as its public seek control.
            player.currentTime = resumePositionRef.current;
            resumePositionRef.current = null;
          }
          if (player.duration > 0) {
            setDuration(player.duration);
          }
        }
      }),
      player.addListener('playToEnd', () => {
        // Video completion NEVER marks the lesson completed; only flush playback checkpoint.
        setIsPlaying(false);
        isPlayingRef.current = false;
        void checkpointRef.current.flushNow(player.currentTime);
      }),
    ];

    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        if (isPlayingRef.current) {
          try {
            player.pause();
          } catch {
            // Safe guard if native player already detached
          }
        }
        void checkpointRef.current.flushNow(lastPositionRef.current);
      }
    });

    return () => {
      retryGenerationRef.current += 1;
      refreshingRef.current = false;
      for (const sub of subs) {
        sub?.remove?.();
      }
      appStateSub?.remove?.();
      void checkpointRef.current.flushNow(lastPositionRef.current);
      try {
        if (isPlayingRef.current) {
          player.pause();
        }
      } catch {
        // Ignore already released native handle
      }
    };
  }, [player]);

  const handleTogglePlay = useCallback(() => {
    if (errorMessage) return;
    if (isPlaying) {
      player.pause();
    } else {
      player.play();
    }
  }, [errorMessage, isPlaying, player]);

  const handleSeekBy = useCallback(
    (deltaSeconds: number) => {
      const upper = duration > 0 ? duration : Number.MAX_SAFE_INTEGER;
      const clampedTarget = Math.max(0, Math.min(upper, player.currentTime + deltaSeconds));
      const actualDelta = clampedTarget - player.currentTime;
      player.seekBy(actualDelta);
      lastPositionRef.current = clampedTarget;
      setCurrentTime(clampedTarget);
      onPositionChange?.(clampedTarget);
      void checkpointRef.current.flushNow(clampedTarget);
    },
    [duration, onPositionChange, player],
  );

  const handleSeekTo = useCallback(
    (requestedPosition: number) => {
      if (!Number.isFinite(requestedPosition) || duration <= 0 || errorMessage) return;
      const currentPosition = player.currentTime;
      if (!Number.isFinite(currentPosition)) return;
      const target = Math.max(0, Math.min(duration, requestedPosition));
      player.seekBy(target - currentPosition);
      lastPositionRef.current = target;
      setCurrentTime(target);
      onPositionChange?.(target);
      void checkpointRef.current.flushNow(target);
    },
    [duration, errorMessage, onPositionChange, player],
  );

  const handleTimelineLayout = useCallback((event: LayoutChangeEvent) => {
    setTimelineWidth(event.nativeEvent.layout.width);
  }, []);

  const handleTimelinePress = useCallback(
    (event: NativeSyntheticEvent<{ locationX: number }>) => {
      if (!Number.isFinite(event.nativeEvent.locationX) || timelineWidth <= 0 || duration <= 0) return;
      const fraction = Math.max(0, Math.min(1, event.nativeEvent.locationX / timelineWidth));
      handleSeekTo(fraction * duration);
    },
    [duration, handleSeekTo, timelineWidth],
  );

  const handleTimelineAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'increment') handleSeekTo(currentTime + 10);
      if (event.nativeEvent.actionName === 'decrement') handleSeekTo(currentTime - 10);
    },
    [currentTime, handleSeekTo],
  );

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (isFullscreen) {
        await videoViewRef.current?.exitFullscreen();
        setIsFullscreen(false);
      } else {
        await videoViewRef.current?.enterFullscreen();
        setIsFullscreen(true);
      }
    } catch {
      // Safe fallback when fullscreen API is unavailable in headless/web test env
    }
  }, [isFullscreen]);

  const handleRetrySource = useCallback(() => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    const generation = retryGenerationRef.current;
    setIsBuffering(true);
    void (async () => {
      try {
        const source = refreshSource ? await refreshSource() : safeUri;
        if (retryGenerationRef.current !== generation) return;
        if (!source) throw new Error('missing_video_source');
        resumePositionRef.current = lastPositionRef.current;
        await player.replaceAsync(source);
        if (retryGenerationRef.current !== generation) return;
        setErrorMessage(null);
      } catch {
        if (retryGenerationRef.current !== generation) return;
        resumePositionRef.current = null;
        setErrorMessage('Video kaynağı yeniden yüklenemedi.');
      } finally {
        if (retryGenerationRef.current === generation) {
          refreshingRef.current = false;
          setIsBuffering(false);
        }
      }
    })();
  }, [player, refreshSource, safeUri]);

  const handlePlaybackRateChange = useCallback(
    (rate: (typeof PLAYBACK_RATES)[number]) => {
      if (!PLAYBACK_RATES.includes(rate) || errorMessage) return;
      try {
        // expo-video documents playbackRate as a mutable player property.
        // eslint-disable-next-line react-hooks/immutability
        player.playbackRate = rate;
        const appliedRate = player.playbackRate;
        if (!Number.isFinite(appliedRate) || appliedRate !== rate) {
          setPlaybackRateError('Oynatma hızı değiştirilemedi.');
          return;
        }
        setPlaybackRate(appliedRate);
        setPlaybackRateError(null);
      } catch {
        setPlaybackRateError('Oynatma hızı değiştirilemedi.');
      }
    },
    [errorMessage, player],
  );

  const handleSubtitleTrackChange = useCallback(
    (requestedTrack: SubtitleTrack | null) => {
      if (errorMessage || Platform.OS === 'web') return;
      const currentTracks = player.availableSubtitleTracks;
      const canonicalTrack = requestedTrack
        ? currentTracks.find((track) => sameSubtitleTrack(track, requestedTrack)) ?? null
        : null;
      if (requestedTrack && !canonicalTrack) {
        setSubtitleError('Bu altyazı artık kullanılamıyor.');
        setSubtitleTracks(currentTracks);
        return;
      }
      try {
        // Expo Video validates the selected track against this player's current source.
        // eslint-disable-next-line react-hooks/immutability
        player.subtitleTrack = canonicalTrack;
        setSubtitleError(null);
      } catch {
        setSubtitleError('Altyazı seçimi uygulanamadı.');
      }
    },
    [errorMessage, player],
  );

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <Card testID={testID ?? 'lesson-video-player'} padded={false} style={styles.card}>
      <View style={[styles.videoFrame, { backgroundColor: colors.surfaceMuted }]}>
        <VideoView
          ref={videoViewRef}
          player={player}
          style={styles.videoView}
          contentFit="contain"
          nativeControls={false}
          onFullscreenEnter={() => setIsFullscreen(true)}
          onFullscreenExit={() => setIsFullscreen(false)}
          testID="lesson-video-surface"
        />

        {isBuffering ? (
          <View style={styles.errorOverlay} pointerEvents="none">
            <ActivityIndicator color={colors.accent.primary} accessibilityLabel="Video yükleniyor" />
          </View>
        ) : errorMessage ? (
          <View
            testID="video-error-overlay"
            accessibilityRole="alert"
            style={[styles.errorOverlay, { backgroundColor: colors.surfaceElevated }]}
          >
            <Icon name="alert-circle-outline" size={28} tone="danger" />
            <Text variant="label" align="center">
              {errorMessage}
            </Text>
            <Button
              testID="video-error-retry-btn"
              label={TR_STRINGS.common.retry}
              size="md"
              onPress={handleRetrySource}
            />
          </View>
        ) : null}
      </View>

      <View style={styles.controlsWrap}>
        {title ? (
          <Text variant="cardTitle" numberOfLines={2}>
            {title}
          </Text>
        ) : null}

        <Pressable
          testID="video-progress-bar"
          onLayout={handleTimelineLayout}
          onPress={handleTimelinePress}
          onAccessibilityAction={handleTimelineAccessibilityAction}
          accessibilityRole="adjustable"
          accessibilityLabel="Video konumu"
          accessibilityValue={{
            min: 0,
            max: duration,
            now: Math.min(currentTime, duration),
            text: duration > 0 ? `${formatMediaTime(currentTime)} / ${formatMediaTime(duration)}` : 'Süre bilinmiyor',
          }}
          accessibilityActions={[
            { name: 'increment', label: '10 saniye ileri sar' },
            { name: 'decrement', label: '10 saniye geri sar' },
          ]}
          disabled={duration <= 0 || Boolean(errorMessage)}
          style={styles.timelineHitArea}
        >
          <View style={[styles.timelineTrack, { backgroundColor: colors.surfaceMuted }]}>
            <View
              style={[
                styles.timelineFill,
                {
                  width: `${progressPercent}%`,
                  backgroundColor: colors.accent.primary,
                },
              ]}
            />
          </View>
        </Pressable>

        <View style={styles.controlsRow}>
          <View style={styles.leftControls}>
            <IconButton
              testID="video-seek-back-btn"
              name="play-back-outline"
              accessibilityLabel="10 saniye geri sar"
              variant="surface"
              onPress={() => handleSeekBy(-10)}
            />
            <IconButton
              testID="video-play-pause-btn"
              name={isPlaying ? 'pause' : 'play'}
              accessibilityLabel={isPlaying ? 'Videoyu duraklat' : 'Videoyu oynat'}
              variant="accent"
              onPress={handleTogglePlay}
            />
            <IconButton
              testID="video-seek-forward-btn"
              name="play-forward-outline"
              accessibilityLabel="10 saniye ileri sar"
              variant="surface"
              onPress={() => handleSeekBy(10)}
            />
          </View>

          <View style={styles.rightControls}>
            <Text variant="caption" tone="secondary" tabular testID="video-time-label">
              {duration > 0
                ? `${formatMediaTime(currentTime)} / ${formatMediaTime(duration)}`
                : formatMediaTime(currentTime)}
            </Text>
            {onMinimize ? (
              <IconButton
                testID="video-minimize-btn"
                name="contract-outline"
                accessibilityLabel="Mini oynatıcıya küçült"
                onPress={() =>
                  onMinimize({
                    positionSeconds: lastPositionRef.current,
                    isPlaying: isPlayingRef.current,
                  })
                }
              />
            ) : null}
            <IconButton
              testID="video-fullscreen-btn"
              name={isFullscreen ? 'scan-outline' : 'expand-outline'}
              accessibilityLabel={isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
              onPress={() => {
                void handleToggleFullscreen();
              }}
            />
          </View>
        </View>

        <View style={styles.speedControl} accessibilityLabel="Oynatma hızı">
          <Text variant="caption" tone="secondary">Hız</Text>
          <View style={styles.speedOptions}>
            {PLAYBACK_RATES.map((rate) => {
              const selected = playbackRate === rate;
              return (
                <Pressable
                  key={rate}
                  testID={`video-speed-${String(rate).replace('.', '-')}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${rate} kat oynatma hızı`}
                  accessibilityState={{ selected, disabled: Boolean(errorMessage) }}
                  disabled={Boolean(errorMessage)}
                  onPress={() => handlePlaybackRateChange(rate)}
                  style={({ pressed }) => [
                    styles.speedOption,
                    {
                      backgroundColor: selected ? colors.accent.subtle : colors.surfaceMuted,
                      borderColor: selected ? colors.accent.primary : colors.border.subtle,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <Text variant="caption" tone={selected ? 'primary' : 'secondary'}>
                    {rate}×
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {playbackRateError ? (
          <Text variant="caption" tone="danger" accessibilityRole="alert">
            {playbackRateError}
          </Text>
        ) : null}

        <View style={styles.subtitleControl}>
          <Text variant="caption" tone="secondary">Altyazı</Text>
          {Platform.OS === 'web' ? (
            <Text testID="video-subtitle-unavailable" variant="caption" tone="secondary">
              Web oynatıcısında altyazı seçimi desteklenmiyor.
            </Text>
          ) : subtitleTracks === null ? (
            <Text testID="video-subtitle-loading" variant="caption" tone="secondary">
              Altyazı bilgisi yükleniyor.
            </Text>
          ) : subtitleTracks.length === 0 ? (
            <Text testID="video-subtitle-empty" variant="caption" tone="secondary">
              Bu videoda kullanılabilir altyazı yok.
            </Text>
          ) : (
            <View style={styles.subtitleOptions}>
              <Pressable
                testID="video-subtitle-off"
                accessibilityRole="button"
                accessibilityLabel="Altyazıları kapat"
                accessibilityState={{ selected: activeSubtitleTrack === null, disabled: Boolean(errorMessage) }}
                disabled={Boolean(errorMessage)}
                onPress={() => handleSubtitleTrackChange(null)}
                style={({ pressed }) => [styles.subtitleOption, {
                  backgroundColor: activeSubtitleTrack === null ? colors.accent.subtle : colors.surfaceMuted,
                  borderColor: activeSubtitleTrack === null ? colors.accent.primary : colors.border.subtle,
                  opacity: pressed ? 0.78 : 1,
                }]}
              >
                <Text variant="caption" tone={activeSubtitleTrack === null ? 'primary' : 'secondary'}>Kapalı</Text>
              </Pressable>
              {subtitleTracks.map((track, index) => {
                const selected = Boolean(activeSubtitleTrack && sameSubtitleTrack(activeSubtitleTrack, track));
                const label = track.label || track.language || `Altyazı ${index + 1}`;
                return (
                  <Pressable
                    key={`${track.id ?? `${track.language}-${track.label}-${track.name ?? ''}`}-${index}`}
                    testID={`video-subtitle-track-${index}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Altyazı: ${label}`}
                    accessibilityState={{ selected, disabled: Boolean(errorMessage) }}
                    disabled={Boolean(errorMessage)}
                    onPress={() => handleSubtitleTrackChange(track)}
                    style={({ pressed }) => [styles.subtitleOption, {
                      backgroundColor: selected ? colors.accent.subtle : colors.surfaceMuted,
                      borderColor: selected ? colors.accent.primary : colors.border.subtle,
                      opacity: pressed ? 0.78 : 1,
                    }]}
                  >
                    <Text variant="caption" tone={selected ? 'primary' : 'secondary'}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          {subtitleError ? <Text variant="caption" tone="danger" accessibilityRole="alert">{subtitleError}</Text> : null}
        </View>

        {caption ? (
          <Text variant="caption" tone="secondary">
            {caption}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

/**
 * `expo-video` adapter enforcing safe URI validation, debounced + lifecycle-flushed
 * playback checkpoints (never lesson completion), error retry, and resource release on unmount.
 */
export function LessonVideoPlayer(props: LessonVideoPlayerProps) {
  if (props.uri && isStorageMediaUri(props.uri)) {
    return <PrivateVideoPlayer key={`${props.lessonId}:${props.uri}`} {...props} storageUri={props.uri} />;
  }
  const safeUri = sanitizeMediaUri(props.uri);
  if (!safeUri) {
    return (
      <Card testID={props.testID ?? 'unsafe-video-fallback'} style={styles.fallbackCard}>
        <View style={styles.fallbackRow}>
          <Icon name="videocam-off-outline" size={24} tone="warning" />
          <View style={styles.fallbackText}>
            <Text variant="label">Video kullanılamıyor</Text>
            <Text variant="caption" tone="secondary">
              Güvenli video kaynağı doğrulanamadı.
            </Text>
          </View>
        </View>
      </Card>
    );
  }

  return (
    <ActiveVideoPlayer
      key={`${props.lessonId}:${safeUri}`}
      {...props}
      safeUri={safeUri}
    />
  );
}

function PrivateVideoPlayer({ storageUri, ...props }: LessonVideoPlayerProps & { storageUri: string }) {
  const [source, setSource] = useState<string | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const resolveSource = useCallback(async () => {
    const result = await resolveStorageMediaUri(storageUri);
    return result.ok ? sanitizeMediaUri(result.data) : null;
  }, [storageUri]);

  useEffect(() => {
    let active = true;
    void resolveSource().then((url) => { if (active) setSource(url); });
    return () => { active = false; };
  }, [attempt, resolveSource]);

  if (source) return <ActiveVideoPlayer {...props} safeUri={source} refreshSource={resolveSource} />;
  return (
    <Card testID={props.testID}>
      {source === undefined ? <ActivityIndicator accessibilityLabel="Video hazırlanıyor" /> : (
        <>
          <Text variant="label">Video yüklenemedi veya erişim yetkiniz yok.</Text>
          <Button label={TR_STRINGS.common.retry} onPress={() => { setSource(undefined); setAttempt((value) => value + 1); }} />
        </>
      )}
    </Card>
  );
}

const minTarget = getMinTouchTarget();

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
  },
  videoFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  videoView: {
    width: '100%',
    height: '100%',
  },
  errorOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  controlsWrap: {
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    minHeight: minTarget,
  },
  timelineHitArea: {
    width: '100%',
    height: getMinTouchTarget(),
    justifyContent: 'center',
  },
  timelineTrack: {
    width: '100%',
    height: 6,
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
  },
  timelineFill: {
    height: '100%',
    borderRadius: RADIUS.pill,
  },
  leftControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  rightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  speedControl: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  speedOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  speedOption: {
    minWidth: minTarget,
    minHeight: minTarget,
    paddingHorizontal: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  subtitleControl: {
    gap: SPACING.xs,
  },
  subtitleOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  subtitleOption: {
    minWidth: minTarget,
    minHeight: minTarget,
    paddingHorizontal: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  fallbackCard: {
    borderRadius: RADIUS.card,
  },
  fallbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  fallbackText: {
    flex: 1,
    gap: 2,
  },
});
