import { buildYouTubeEmbedUrl, parseYouTubeVideoSource } from '@/features/media/youtubeSource';

describe('YouTube source parsing', () => {
  it.each([
    'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    'https://youtu.be/M7lc1UVf-VE?t=45',
    'https://youtube.com/embed/M7lc1UVf-VE?start=45',
    'M7lc1UVf-VE',
    '  M7lc1UVf-VE  ',
  ])('normalizes supported HTTPS URL or bare ID %s', (url) => {
    expect(parseYouTubeVideoSource(url)).toEqual({
      videoId: 'M7lc1UVf-VE',
      canonicalUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
      revision: 'youtube:M7lc1UVf-VE',
    });
  });

  it.each([
    'http://youtube.com/watch?v=M7lc1UVf-VE',
    'https://youtube.com.evil.test/watch?v=M7lc1UVf-VE',
    'https://youtube.com@evil.test/watch?v=M7lc1UVf-VE',
    'https://youtube.com:444/watch?v=M7lc1UVf-VE',
    'https://youtube.com/shorts/M7lc1UVf-VE',
    'https://youtube.com/embed/invalid',
    'javascript:alert(1)',
    'M7lc1UVf-V',
    'M7lc1UVf-VEX',
    'M7lc1UVf V-E',
    'youtube.com',
    '/M7lc1UVf-VE',
  ])('rejects unsafe or unsupported source %s', (url) => {
    expect(parseYouTubeVideoSource(url)).toBeNull();
  });
});

describe('official YouTube embed URL', () => {
  it('keeps the official host, app origin, controls, and identity context', () => {
    expect(buildYouTubeEmbedUrl('M7lc1UVf-VE', 'https://academy.example')).toBe(
      'https://www.youtube.com/embed/M7lc1UVf-VE?enablejsapi=1&origin=https%3A%2F%2Facademy.example&playsinline=1&controls=1',
    );
  });
});
