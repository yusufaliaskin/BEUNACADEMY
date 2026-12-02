const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export function isYouTubeVideoId(value: unknown): value is string {
  return typeof value === 'string' && VIDEO_ID_PATTERN.test(value.trim());
}

export interface NocookieEmbedOptions {
  /** App origin for the official IFrame API (web only). */
  readonly origin?: string;
  /** Enables the JavaScript IFrame API handshake. */
  readonly enableJsApi?: boolean;
}

/**
 * Builds the privacy-enhanced official YouTube embed URL.
 * Autoplay stays disabled; the player renders inline and keeps native controls.
 */
export function buildNocookieEmbedUrl(videoId: string, options: NocookieEmbedOptions = {}): string {
  const id = videoId.trim();
  if (!VIDEO_ID_PATTERN.test(id)) throw new Error('Invalid YouTube video ID');

  const params = new URLSearchParams({
    rel: '0',
    playsinline: '1',
    controls: '1',
  });
  if (options.enableJsApi) params.set('enablejsapi', '1');
  if (options.enableJsApi && options.origin) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(options.origin);
    } catch {
      throw new Error('A valid app origin is required for the YouTube player');
    }
    if (
      (parsedOrigin.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsedOrigin.hostname)) ||
      parsedOrigin.origin === 'null' ||
      parsedOrigin.username !== '' ||
      parsedOrigin.password !== ''
    ) {
      throw new Error('A valid app origin is required for the YouTube player');
    }
    params.set('origin', parsedOrigin.origin);
  }
  return `https://www.youtube-nocookie.com/embed/${id}?${params.toString()}`;
}

export function canonicalYouTubeWatchUrl(videoId: string): string {
  if (!VIDEO_ID_PATTERN.test(videoId.trim())) throw new Error('Invalid YouTube video ID');
  return `https://www.youtube.com/watch?v=${videoId.trim()}`;
}