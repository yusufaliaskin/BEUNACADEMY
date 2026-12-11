import { useCallback, useState } from 'react';

export interface MiniPlayerState {
  visible: boolean;
  title: string;
  positionSeconds: number;
  isPlaying: boolean;
}

export function useVideoPlayer() {
  const [miniPlayer, setMiniPlayer] = useState<MiniPlayerState | null>(null);

  const handleMinimizeVideo = useCallback((state: { title: string; positionSeconds: number; isPlaying: boolean }) => {
    setMiniPlayer({
      visible: true,
      title: state.title,
      positionSeconds: state.positionSeconds,
      isPlaying: state.isPlaying,
    });
  }, []);

  const togglePlay = useCallback(() => {
    setMiniPlayer((prev) => (prev ? { ...prev, isPlaying: !prev.isPlaying } : prev));
  }, []);

  const dismiss = useCallback(() => setMiniPlayer(null), []);

  return { miniPlayer, handleMinimizeVideo, togglePlay, dismiss };
}
