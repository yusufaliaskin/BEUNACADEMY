import React, { useEffect, useMemo, useState, type ComponentType } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';
import { parseYouTubeVideoSource } from '../youtubeSource';
import { buildNocookieEmbedUrl, canonicalYouTubeWatchUrl, isYouTubeVideoId } from '../youtubeEmbed';
import { Text } from '@/design-system/primitives';

export interface YouTubePlayerProps {
  sourceUrl?: string | null;
  /** Trusted 11-character YouTube video ID; takes precedence over `sourceUrl`. */
  videoId?: string | null;
  title: string;
  onStateChange?: (state: 'loading' | 'unstarted' | 'buffering' | 'playing' | 'paused' | 'ended') => void;
  onError?: (error: { code: number; message: string }) => void;
  testID?: string;
}

/**
 * Native player: the same official privacy-enhanced YouTube embed inside a WebView.
 * The WebView ships as an optional native module; when it is unavailable the player
 * degrades to an explicit "video kullanılamıyor" state instead of a fake surface.
 */
export function YouTubePlayer({
  sourceUrl,
  videoId: videoIdProp,
  title,
  onError,
  testID = 'youtube-player',
}: YouTubePlayerProps) {
  const [WebViewComponent, setWebViewComponent] = useState<ComponentType<Record<string, unknown>> | null>(null);
  const [moduleFailed, setModuleFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    let active = true;
    void import('react-native-webview')
      .then((module) => {
        if (active) setWebViewComponent(() => module.WebView as unknown as ComponentType<Record<string, unknown>>);
      })
      .catch(() => {
        if (active) setModuleFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const parsedSource = sourceUrl ? parseYouTubeVideoSource(sourceUrl) : null;
  const videoId = useMemo(
    () =>
      isYouTubeVideoId(videoIdProp)
        ? videoIdProp.trim()
        : isYouTubeVideoId(parsedSource?.videoId)
          ? parsedSource.videoId
          : null,
    [parsedSource, videoIdProp],
  );
  const embedUrl = useMemo(() => {
    if (!videoId) return null;
    try {
      return buildNocookieEmbedUrl(videoId);
    } catch {
      return null;
    }
  }, [videoId]);
  const canonicalUrl = videoId
    ? (parsedSource?.videoId === videoId ? parsedSource.canonicalUrl : canonicalYouTubeWatchUrl(videoId))
    : null;

  const fail = () => {
    setLoading(false);
    setLoadFailed(true);
    onError?.({ code: 0, message: 'Video oynatılamıyor.' });
  };

  const showPlayer = Boolean(embedUrl && WebViewComponent && !loadFailed);

  return (
    <View
      testID={testID}
      style={styles.container}
      accessibilityLabel={`${title} — YouTube video oynatıcısı`}
    >
      {showPlayer && WebViewComponent ? (
        <View style={styles.frame}>
          <WebViewComponent
            key={`${videoId}:${retryNonce}`}
            source={{ uri: embedUrl }}
            style={styles.webview}
            originWhitelist={['https://*']}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction
            setSupportMultipleWindows={false}
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => setLoading(false)}
            onError={fail}
            onHttpError={fail}
            testID={`${testID}-webview`}
          />
          {loading ? (
            <View pointerEvents="none" style={styles.loadingOverlay}>
              <ActivityIndicator size="small" color="#9E1B32" />
              <Text style={styles.status}>Video yükleniyor…</Text>
            </View>
          ) : null}
        </View>
      ) : !loadFailed && !moduleFailed && embedUrl ? (
        <View style={styles.fallback}>
          <ActivityIndicator size="small" color="#9E1B32" />
          <Text style={styles.message}>Video oynatıcı hazırlanıyor…</Text>
        </View>
      ) : (
        <View style={styles.fallback}>
          <Text accessibilityRole="text" style={styles.message}>
            {videoId
              ? 'Video şu anda kullanılamıyor.'
              : 'Geçerli bir YouTube video bağlantısı bulunamadı.'}
          </Text>
          {canonicalUrl ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="YouTube’da Aç"
              onPress={() => void Linking.openURL(canonicalUrl)}
              style={styles.action}
            >
              <Text style={styles.actionText}>YouTube’da Aç</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      {loadFailed && canonicalUrl ? (
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Video oynatıcısını yeniden dene"
            onPress={() => {
              setLoadFailed(false);
              setLoading(true);
              setRetryNonce((value) => value + 1);
            }}
            style={styles.action}
          >
            <Text style={styles.actionText}>Yeniden Dene</Text>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="YouTube’da Aç"
            onPress={() => void Linking.openURL(canonicalUrl)}
            style={styles.action}
          >
            <Text style={styles.actionText}>YouTube’da Aç</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', minWidth: 200 },
  frame: { width: '100%', aspectRatio: 16 / 9, minHeight: 200, backgroundColor: '#000' },
  webview: { flex: 1, backgroundColor: '#000' },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  status: { color: '#FFFFFF', fontSize: 13 },
  fallback: {
    minHeight: 200,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 20,
    backgroundColor: '#F6F7F8',
  },
  message: { color: '#50545A', textAlign: 'center', fontSize: 14 },
  actions: { flexDirection: 'row', gap: 12, paddingTop: 8 },
  action: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#9E1B32',
  },
  actionText: { color: '#FFFFFF', fontWeight: '600' },
});