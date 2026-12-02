const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export interface YouTubeVideoSource {
  videoId: string;
  canonicalUrl: string;
  /** Stable identity revision. Persisted source revisions should override this when available. */
  revision: string;
}

function sourceForVideoId(videoId: string): YouTubeVideoSource {
  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    revision: `youtube:${videoId}`,
  };
}

/**
 * Accepts only the supported public HTTPS YouTube URL shapes or a bare 11-character
 * video ID. Returns null for anything else; performs no network calls.
 */
export function parseYouTubeVideoSource(input: string): YouTubeVideoSource | null {
  const trimmed = input.trim();
  if (VIDEO_ID_PATTERN.test(trimmed)) return sourceForVideoId(trimmed);

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    url.protocol !== 'https:' ||
    !YOUTUBE_HOSTS.has(url.hostname.toLowerCase()) ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== ''
  ) {
    return null;
  }

  let videoId: string | null = null;
  if (url.hostname.toLowerCase() === 'youtu.be') {
    const match = /^\/([^/]+)$/.exec(url.pathname);
    videoId = match?.[1] ?? null;
  } else if (url.pathname === '/watch') {
    const ids = url.searchParams.getAll('v');
    if (ids.length === 1) videoId = ids[0] ?? null;
  } else {
    const match = /^\/embed\/([^/]+)$/.exec(url.pathname);
    videoId = match?.[1] ?? null;
  }

  if (!videoId || !VIDEO_ID_PATTERN.test(videoId)) return null;

  return sourceForVideoId(videoId);
}

/** Builds the official IFrame API URL while preserving app origin/referrer identity. */
export function buildYouTubeEmbedUrl(videoId: string, origin: string): string {
  if (!VIDEO_ID_PATTERN.test(videoId)) throw new Error('Invalid YouTube video ID');
  const parsedOrigin = new URL(origin);
  if (
    (parsedOrigin.protocol !== 'https:' && parsedOrigin.hostname !== 'localhost') ||
    parsedOrigin.origin === 'null' ||
    parsedOrigin.username !== '' ||
    parsedOrigin.password !== ''
  ) {
    throw new Error('A valid app origin is required for the YouTube player');
  }

  const params = new URLSearchParams({
    enablejsapi: '1',
    origin: parsedOrigin.origin,
    playsinline: '1',
    controls: '1',
  });
  return `https://www.youtube.com/embed/${videoId}?${params.toString()}`;
}
