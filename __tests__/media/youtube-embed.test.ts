import {
  buildNocookieEmbedUrl,
  canonicalYouTubeWatchUrl,
  isYouTubeVideoId,
} from '@/features/media/youtubeEmbed';

describe('official YouTube embed URLs', () => {
  const videoId = 'dQw4w9WgXcQ';

  it('uses the privacy-enhanced nocookie host with the official IFrame API and no autoplay', () => {
    const url = new URL(buildNocookieEmbedUrl(videoId, { enableJsApi: true, origin: 'https://app.example.test' }));
    expect(url.hostname).toBe('www.youtube-nocookie.com');
    expect(url.pathname).toBe(`/embed/${videoId}`);
    expect(url.searchParams.get('enablejsapi')).toBe('1');
    expect(url.searchParams.get('rel')).toBe('0');
    expect(url.searchParams.get('origin')).toBe('https://app.example.test');
    expect(url.searchParams.get('autoplay')).toBeNull();
  });

  it('keeps native embeds origin-free and still privacy-enhanced', () => {
    const url = new URL(buildNocookieEmbedUrl(videoId));
    expect(url.hostname).toBe('www.youtube-nocookie.com');
    expect(url.searchParams.get('enablejsapi')).toBeNull();
    expect(url.searchParams.get('origin')).toBeNull();
  });

  it('rejects malformed IDs and insecure origins', () => {
    expect(() => buildNocookieEmbedUrl('short')).toThrow();
    expect(() => buildNocookieEmbedUrl(videoId, { enableJsApi: true, origin: 'http://evil.example.test' })).toThrow();
    expect(() => canonicalYouTubeWatchUrl('bad id')).toThrow();
  });

  it('recognizes only 11-character video IDs', () => {
    expect(isYouTubeVideoId(videoId)).toBe(true);
    expect(isYouTubeVideoId('dQw4w9WgXc')).toBe(false);
    expect(isYouTubeVideoId('dQw4w9WgXcQ ')).toBe(true);
    expect(isYouTubeVideoId(null)).toBe(false);
  });
});