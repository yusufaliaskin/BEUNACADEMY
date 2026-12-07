import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { parseYouTubeVideoSource } from '../youtubeSource';
import { buildNocookieEmbedUrl, canonicalYouTubeWatchUrl, isYouTubeVideoId } from '../youtubeEmbed';
import { Text } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useTheme } from '@/providers/ThemeProvider';

type YouTubeState = 'loading' | 'unstarted' | 'buffering' | 'playing' | 'paused' | 'ended';
type YouTubeError = { code: number; message: string };
interface YouTubePlayerApi {
  destroy(): void;
}
interface YouTubeEvent<T> {
  data: T;
}
interface YouTubeApi {
  Player: new (
    iframe: HTMLIFrameElement,
    options: {
      events: {
        onReady: () => void;
        onStateChange: (event: YouTubeEvent<number>) => void;
        onError: (event: YouTubeEvent<number>) => void;
      };
    },
  ) => YouTubePlayerApi;
}

declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
    __beunYouTubeIframeApiPromise?: Promise<YouTubeApi>;
  }
}

export interface YouTubePlayerProps {
  sourceUrl?: string | null;
  /** Trusted 11-character YouTube video ID; takes precedence over `sourceUrl`. */
  videoId?: string | null;
  title: string;
  onStateChange?: (state: YouTubeState) => void;
  onError?: (error: YouTubeError) => void;
  testID?: string;
}

function loadIframeApi(): Promise<YouTubeApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (window.__beunYouTubeIframeApiPromise) return window.__beunYouTubeIframeApiPromise;

  window.__beunYouTubeIframeApiPromise = new Promise<YouTubeApi>((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(() => {
      window.__beunYouTubeIframeApiPromise = undefined;
      window.onYouTubeIframeAPIReady = previousReady;
      reject(new Error('YouTube IFrame API request timed out'));
    }, 15_000);
    const handleReady = () => {
      try {
        previousReady?.();
      } catch {
        // A third-party readiness hook must not prevent our player from initializing.
      } finally {
        window.clearTimeout(timeout);
        if (window.YT?.Player) resolve(window.YT);
        else {
          window.__beunYouTubeIframeApiPromise = undefined;
          reject(new Error('YouTube IFrame API loaded without its Player constructor'));
        }
      }
    };
    window.onYouTubeIframeAPIReady = handleReady;

    let script = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        window.__beunYouTubeIframeApiPromise = undefined;
        window.onYouTubeIframeAPIReady = previousReady;
        reject(new Error('Could not load the YouTube IFrame API'));
      };
      document.head.appendChild(script);
    } else {
      script.addEventListener('error', () => {
        window.clearTimeout(timeout);
        window.__beunYouTubeIframeApiPromise = undefined;
        window.onYouTubeIframeAPIReady = previousReady;
        reject(new Error('Could not load the YouTube IFrame API'));
      }, { once: true });
    }
  });

  return window.__beunYouTubeIframeApiPromise;
}

function getErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'Bu video bağlantısı geçersiz.';
    case 5:
      return 'Video oynatılırken bir sorun oluştu.';
    case 100:
      return 'Video artık kullanılamıyor veya gizli.';
    case 101:
    case 150:
      return 'Video sahibi uygulama içinde oynatmaya izin vermiyor.';
    case 153:
      return 'YouTube uygulama kaynağını doğrulayamadı (HTTP Referer / istemci kimliği).';
    default:
      return 'YouTube videosu şu anda oynatılamıyor.';
  }
}

const STATE_BY_CODE: Record<number, YouTubeState> = {
  [-1]: 'unstarted',
  0: 'ended',
  1: 'playing',
  2: 'paused',
  3: 'buffering',
  5: 'unstarted',
};

/** Web implementation backed by YouTube's official IFrame Player API (privacy-enhanced host). */
export function YouTubePlayer({
  sourceUrl,
  videoId: videoIdProp,
  title,
  onStateChange,
  onError,
  testID = 'youtube-player',
}: YouTubePlayerProps) {
  const { colors } = useTheme();
  const parsedSource = sourceUrl ? parseYouTubeVideoSource(sourceUrl) : null;
  const videoId = isYouTubeVideoId(videoIdProp)
    ? videoIdProp.trim()
    : isYouTubeVideoId(parsedSource?.videoId)
      ? parsedSource.videoId
      : null;
  const canonicalUrl = videoId
    ? (parsedSource?.videoId === videoId ? parsedSource.canonicalUrl : canonicalYouTubeWatchUrl(videoId))
    : null;
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const playerRef = useRef<YouTubePlayerApi | null>(null);
  const callbackRef = useRef({ onStateChange, onError });
  const [reportedState, setReportedState] = useState<{
    revision: string;
    value: YouTubeState;
  } | null>(null);
  const [reportedError, setReportedError] = useState<{
    revision: string;
    message: string;
  } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const revision = `${videoId ?? 'invalid-source'}:${retryNonce}`;

  let embedUrl: string | null = null;
  let originError = false;
  if (videoId && typeof window !== 'undefined') {
    try {
      embedUrl = buildNocookieEmbedUrl(videoId, {
        enableJsApi: true,
        origin: window.location.origin,
      });
    } catch {
      embedUrl = null;
      originError = true;
    }
  }

  const sourceError = !videoId
    ? 'Geçerli bir YouTube video bağlantısı bulunamadı.'
    : originError
      ? 'YouTube oynatıcısı için güvenli bir web uygulaması adresi gerekli.'
      : null;
  const errorMessage =
    sourceError ?? (reportedError?.revision === revision ? reportedError.message : null);
  const state = reportedState?.revision === revision ? reportedState.value : 'loading';

  useEffect(() => {
    callbackRef.current = { onStateChange, onError };
  }, [onStateChange, onError]);

  useEffect(() => {
    if (!videoId || !embedUrl) return;

    let active = true;
    const updateState = (next: YouTubeState) => {
      setReportedState({ revision, value: next });
      callbackRef.current.onStateChange?.(next);
    };

    loadIframeApi()
      .then((api) => {
        if (!active || !iframeRef.current) return;
        playerRef.current = new api.Player(iframeRef.current, {
          events: {
            onReady: () => {
              if (active) updateState('unstarted');
            },
            onStateChange: (event) => {
              if (active) updateState(STATE_BY_CODE[event.data] ?? 'unstarted');
            },
            onError: (event) => {
              if (!active) return;
              const message = getErrorMessage(event.data);
              setReportedError({ revision, message });
              callbackRef.current.onError?.({ code: event.data, message });
            },
          },
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : 'YouTube bağlantısı kurulamadı.';
        setReportedError({ revision, message });
        callbackRef.current.onError?.({ code: 0, message });
      });

    return () => {
      active = false;
      const player = playerRef.current;
      playerRef.current = null;
      try {
        player?.destroy();
      } catch {
        // The iframe may already have been removed by React during a source change.
      }
    };
  }, [videoId, revision, embedUrl, retryNonce]);

  const openYouTube = () => {
    if (canonicalUrl && typeof window !== 'undefined') {
      window.open(canonicalUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <View testID={testID} style={styles.container}>
      {videoId && embedUrl ? (
        <View style={[styles.frame, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
          <iframe
            key={`${videoId}:${retryNonce}`}
            ref={iframeRef}
            title={`${title} — YouTube video oynatıcısı`}
            src={embedUrl}
            width="100%"
            height="100%"
            allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            style={iframeStyle}
          />
        </View>
      ) : null}

      <Text accessibilityLiveRegion="polite" variant="caption" tone="secondary" style={styles.status}>
        {errorMessage ??
          (state === 'loading'
            ? 'YouTube oynatıcı yükleniyor…'
            : state === 'buffering'
              ? 'Video hazırlanıyor…'
              : '')}
      </Text>

      {errorMessage && canonicalUrl ? (
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="YouTube uygulamasında aç"
            onPress={openYouTube}
            style={({ pressed }) => [
              styles.action,
              {
                backgroundColor: colors.primaryAction.background,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text variant="button" style={{ color: colors.primaryAction.foreground }}>
              YouTube’da Aç
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Video oynatıcısını yeniden dene"
            onPress={() => {
              setReportedError(null);
              setRetryNonce((value) => value + 1);
            }}
            style={({ pressed }) => [
              styles.action,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border.strong,
                borderWidth: BORDER_WIDTH.thin,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text variant="button" tone="primary">
              Yeniden Dene
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const iframeStyle: React.CSSProperties = { width: '100%', height: '100%', border: 0 };
const minTarget = getMinTouchTarget();

const styles = StyleSheet.create({
  container: { width: '100%', minWidth: 200 },
  frame: {
    width: '100%',
    aspectRatio: 16 / 9,
    minWidth: 200,
    minHeight: 180,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.hairline,
    overflow: 'hidden',
  },
  status: { minHeight: 20, paddingTop: SPACING.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, paddingTop: SPACING.sm },
  action: {
    minHeight: minTarget,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    borderRadius: RADIUS.control,
  },
});