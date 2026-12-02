import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { ok } from '@/contracts/errors';
import type { LearningRepository } from '@/contracts/repositories';
import type { VideoCheckpoint } from '@/contracts/models';
import { LessonVideoPlayer } from '@/features/media/ui/LessonVideoPlayer';

jest.mock('expo-video', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const players: {
    currentTime: number;
    duration: number;
    playbackRate: number;
    subtitleTrack: { id?: string; language: string; label: string; name?: string } | null;
    availableSubtitleTracks: { id?: string; language: string; label: string; name?: string }[];
    emit: (event: string, payload?: Record<string, unknown>) => void;
    seekBy: jest.Mock;
  }[] = [];
  let nextDuration = 100;
  const createPlayer = () => {
    const listeners = new Map<string, Set<(payload: Record<string, unknown>) => void>>();
    const player = {
      playing: false,
      currentTime: 0,
      duration: nextDuration,
      playbackRate: 1,
      subtitleTrack: null,
      availableSubtitleTracks: [],
      timeUpdateEventInterval: 0,
      audioMixingMode: 'auto',
      play: jest.fn(),
      pause: jest.fn(),
      seekBy: jest.fn((seconds: number) => {
        player.currentTime = Math.max(0, player.currentTime + seconds);
      }),
      replaceAsync: jest.fn().mockResolvedValue(undefined),
      release: jest.fn(),
      addListener: jest.fn((event: string, callback: (payload: Record<string, unknown>) => void) => {
        const entries = listeners.get(event) ?? new Set();
        entries.add(callback);
        listeners.set(event, entries);
        return { remove: () => entries.delete(callback) };
      }),
      emit: (event: string, payload: Record<string, unknown> = {}) => {
        for (const callback of listeners.get(event) ?? []) callback(payload);
      },
    };
    players.push(player);
    return player;
  };
  class VideoView extends ReactActual.Component<{ testID?: string }> {
    render() {
      return <View testID={this.props.testID ?? 'video-surface'} />;
    }
  }
  return {
    __esModule: true,
    __players: players,
    __setNextDuration: (duration: number) => { nextDuration = duration; },
    useVideoPlayer: (_source: unknown, setup?: (value: ReturnType<typeof createPlayer>) => void) => {
      const ref = ReactActual.useRef<ReturnType<typeof createPlayer> | null>(null);
      if (!ref.current) {
        const player = createPlayer();
        setup?.(player);
        ref.current = player;
      }
      return ref.current;
    },
    VideoView,
  };
});

function getPlayers() {
  return (jest.requireMock('expo-video') as { __players: {
    currentTime: number;
    duration: number;
    playbackRate: number;
    subtitleTrack: { id?: string; language: string; label: string; name?: string } | null;
    availableSubtitleTracks: { id?: string; language: string; label: string; name?: string }[];
    emit: (event: string, payload?: Record<string, unknown>) => void;
    seekBy: jest.Mock;
  }[] }).__players;
}

function getPlayer() {
  return getPlayers().at(-1)!;
}

function setNextDuration(duration: number) {
  (jest.requireMock('expo-video') as { __setNextDuration: (value: number) => void }).__setNextDuration(duration);
}

function makeRepo() {
  const saveVideoPosition = jest.fn(async (input: {
    lessonId: string;
    positionSeconds: number;
    revision: number;
  }) => ok({
    lessonId: input.lessonId,
    positionSeconds: input.positionSeconds,
    revision: input.revision,
    updatedAt: '2026-11-27T00:00:00Z',
  } as VideoCheckpoint));
  const completeLesson = jest.fn();
  return {
    repo: { saveVideoPosition, completeLesson } as unknown as LearningRepository,
    saveVideoPosition,
    completeLesson,
  };
}

async function renderPlayer(
  learningRepo: LearningRepository,
  lessonId = 'lesson-video',
  uri = 'https://cdn.beun.edu.tr/video/lesson.mp4',
) {
  return await render(
    <ThemeProvider initialPreference="light" initialReduceMotion={false}>
      <LessonVideoPlayer
        lessonId={lessonId}
        uri={uri}
        learningRepo={learningRepo}
      />
    </ThemeProvider>,
  );
}

describe('LessonVideoPlayer timeline seek', () => {
  beforeEach(() => {
    getPlayers().splice(0);
    setNextDuration(100);
  });

  it('changes only supported playback rates and keeps the selected rate accessible', async () => {
    const { repo, saveVideoPosition, completeLesson } = makeRepo();
    const view = await renderPlayer(repo);
    const speedButton = view.getByTestId('video-speed-1-5');

    expect(view.getByTestId('video-speed-1').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(speedButton);

    expect(getPlayer().playbackRate).toBe(1.5);
    expect(speedButton.props.accessibilityState.selected).toBe(true);
    expect(saveVideoPosition).not.toHaveBeenCalled();
    expect(completeLesson).not.toHaveBeenCalled();
    expect(getPlayer().seekBy).not.toHaveBeenCalled();
  });

  it('selects only current native subtitle tracks and supports turning subtitles off', async () => {
    const { repo } = makeRepo();
    const view = await renderPlayer(repo);
    const track = { id: 'sub-en', language: 'en', label: 'English' };
    getPlayer().availableSubtitleTracks = [track];

    await act(async () => getPlayer().emit('availableSubtitleTracksChange', {
      availableSubtitleTracks: [track],
      oldAvailableSubtitleTracks: [],
    }));
    const englishButton = view.getByTestId('video-subtitle-track-0');
    await fireEvent.press(englishButton);
    expect(getPlayer().subtitleTrack).toEqual(track);
    await act(async () => getPlayer().emit('subtitleTrackChange', { subtitleTrack: track }));
    expect(englishButton.props.accessibilityState.selected).toBe(true);

    await fireEvent.press(view.getByTestId('video-subtitle-off'));
    expect(getPlayer().subtitleTrack).toBeNull();
    await act(async () => getPlayer().emit('subtitleTrackChange', { subtitleTrack: null }));
    expect(view.getByTestId('video-subtitle-off').props.accessibilityState.selected).toBe(true);

    getPlayer().availableSubtitleTracks = [];
    await act(async () => getPlayer().emit('availableSubtitleTracksChange', {
      availableSubtitleTracks: [],
      oldAvailableSubtitleTracks: [track],
    }));
    expect(getPlayer().subtitleTrack).toBeNull();
    expect(view.queryByTestId('video-subtitle-track-0')).toBeNull();
    expect(view.getByTestId('video-subtitle-empty')).toBeTruthy();
  });

  it('reports unavailable subtitle selection for nullable sources without creating a player', async () => {
    const { repo } = makeRepo();
    const view = await render(
      <ThemeProvider initialPreference="light" initialReduceMotion={false}>
        <LessonVideoPlayer lessonId="lesson-video" uri={null} learningRepo={repo} />
      </ThemeProvider>,
    );

    expect(view.getByTestId('unsafe-video-fallback')).toBeTruthy();
    expect(view.queryByTestId('video-subtitle-loading')).toBeNull();
    expect(view.queryByTestId('video-subtitle-empty')).toBeNull();
  });

  it('seeks to the measured timeline position and checkpoints position only', async () => {
    const { repo, saveVideoPosition, completeLesson } = makeRepo();
    const view = await renderPlayer(repo);

    const timeline = view.getByTestId('video-progress-bar');
    await fireEvent(timeline, 'layout', { nativeEvent: { layout: { width: 200, height: 48, x: 0, y: 0 } } });
    getPlayer().currentTime = Number.NaN;
    await fireEvent.press(timeline, { nativeEvent: { locationX: 75 } });
    expect(getPlayer().seekBy).not.toHaveBeenCalled();
    getPlayer().currentTime = 0;
    await fireEvent.press(timeline, { nativeEvent: { locationX: 75 } });

    expect(getPlayer().currentTime).toBe(37.5);
    await act(async () => getPlayer().emit('timeUpdate', { currentTime: 38.25 }));
    expect(view.getByTestId('video-progress-bar').props.accessibilityValue.now).toBe(38.25);
    await waitFor(() => expect(saveVideoPosition).toHaveBeenCalledWith(
      expect.objectContaining({ lessonId: 'lesson-video', positionSeconds: 37 }),
    ));
    expect(completeLesson).not.toHaveBeenCalled();
    expect(saveVideoPosition.mock.calls[0]?.[0]).not.toHaveProperty('xp');
  });

  it('clamps timeline taps and accessible adjustments to known duration', async () => {
    const { repo, saveVideoPosition } = makeRepo();
    const view = await renderPlayer(repo);
    const timeline = view.getByTestId('video-progress-bar');
    await fireEvent(timeline, 'layout', { nativeEvent: { layout: { width: 200, height: 48, x: 0, y: 0 } } });

    await fireEvent.press(timeline, { nativeEvent: { locationX: 250 } });
    expect(getPlayer().currentTime).toBe(100);
    await fireEvent(timeline, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(getPlayer().currentTime).toBe(90);
    await waitFor(() => expect(saveVideoPosition).toHaveBeenLastCalledWith(
      expect.objectContaining({ positionSeconds: 90 }),
    ));
  });

  it('disables seeking with unknown duration and keeps the ±10 second controls', async () => {
    const { repo, saveVideoPosition } = makeRepo();
    setNextDuration(0);
    const view = await renderPlayer(repo);
    const timeline = view.getByTestId('video-progress-bar');
    expect(timeline.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(timeline, { nativeEvent: { locationX: 50 } });
    expect(getPlayer().currentTime).toBe(0);
    expect(saveVideoPosition).not.toHaveBeenCalled();

    setNextDuration(100);
    await fireEvent.press(view.getByTestId('video-seek-forward-btn'));
    expect(getPlayer().seekBy).toHaveBeenCalledWith(10);
  });

  it('isolates source and lesson changes from events emitted by the old player', async () => {
    const { repo, saveVideoPosition } = makeRepo();
    const view = await renderPlayer(repo);
    const previousPlayer = getPlayer();
    previousPlayer.currentTime = 24;
    await act(async () => previousPlayer.emit('timeUpdate', { currentTime: 24 }));

    await view.rerender(
      <ThemeProvider initialPreference="light" initialReduceMotion={false}>
        <LessonVideoPlayer
          lessonId="lesson-next"
          uri="https://cdn.beun.edu.tr/video/next.mp4"
          learningRepo={repo}
        />
      </ThemeProvider>,
    );
    const nextPlayer = getPlayer();
    expect(nextPlayer).not.toBe(previousPlayer);

    previousPlayer.currentTime = 80;
    await act(async () => {
      previousPlayer.emit('timeUpdate', { currentTime: 80 });
      previousPlayer.emit('playbackRateChange', { playbackRate: 2, oldPlaybackRate: 1 });
    });
    expect(view.getByTestId('video-speed-1').props.accessibilityState.selected).toBe(true);
    expect(getPlayer().playbackRate).toBe(1);
    await waitFor(() => expect(saveVideoPosition).toHaveBeenCalled());
    expect(saveVideoPosition.mock.calls.every(([input]) => input.lessonId === 'lesson-video')).toBe(true);
  });
});
