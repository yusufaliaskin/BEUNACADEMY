import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { parseLessonBlock, resolveYouTubeVideoId, sanitizeLessonBlocks } from '@/features/learning/domain/lessonContent';
import { LessonBlockRenderer } from '@/features/learning/ui/LessonBlockRenderer';
import { ThemeProvider } from '@/providers/ThemeProvider';

jest.mock('@/features/media/ui/YouTubePlayer', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactActual = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Native = require('react-native');
  return {
    YouTubePlayer: ({ videoId, title }: { videoId?: string | null; title: string }) =>
      ReactActual.createElement(Native.Text, { testID: `mocked-youtube-${videoId}` }, title),
  };
});

describe('local YouTube lesson blocks', () => {
  it('normalizes tolerant local block shapes to a youtube block', () => {
    const byId = parseLessonBlock({
      id: 'b1', position: 1, type: 'youtube', payload: { videoId: 'dQw4w9WgXcQ', title: 'Ders videosu' },
    });
    expect(byId).toMatchObject({ type: 'youtube', videoId: 'dQw4w9WgXcQ', title: 'Ders videosu' });

    const byUrl = parseLessonBlock({
      id: 'b2', position: 2, type: 'youtube', payload: { youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
    });
    expect(byUrl).toMatchObject({ type: 'youtube', videoId: 'dQw4w9WgXcQ' });
  });

  it('keeps invalid sources as an honest unsupported block, never a fake player', () => {
    const invalid = parseLessonBlock({
      id: 'b3', position: 3, type: 'youtube', payload: { youtubeUrl: 'https://example.com/watch?v=dQw4w9WgXcQ' },
    });
    expect(invalid).toMatchObject({ type: 'unknown', rawType: 'youtube' });
  });

  it('sorts mixed blocks by position and preserves youtube entries', () => {
    const blocks = sanitizeLessonBlocks([
      { id: 'b2', position: 2, type: 'paragraph', payload: { text: 'Metin' } },
      { id: 'b1', position: 1, type: 'youtube', payload: { videoId: 'dQw4w9WgXcQ' } },
    ]);
    expect(blocks.map((block) => block.type)).toEqual(['youtube', 'paragraph']);
  });
});

describe('lesson video blocks that reference YouTube', () => {
  it('resolves supported public YouTube URLs and bare IDs', () => {
    expect(resolveYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(resolveYouTubeVideoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(resolveYouTubeVideoId('https://vimeo.com/123')).toBeNull();
  });

  it('routes youtube and youtube-video blocks to the real player component', async () => {
    const wrapper = (children: React.ReactNode) => (
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <ThemeProvider>{children}</ThemeProvider>
      </SafeAreaProvider>
    );

    await render(wrapper(
      <LessonBlockRenderer
        block={{ id: 'yt-1', lessonId: 'lesson-1', position: 1, type: 'youtube', videoId: 'dQw4w9WgXcQ', title: 'Ders videosu' }}
      />,
    ));
    expect(screen.getByTestId('mocked-youtube-dQw4w9WgXcQ')).toBeTruthy();

    await render(wrapper(
      <LessonBlockRenderer
        block={{
          id: 'v-1', lessonId: 'lesson-1', position: 2, type: 'video', provider: 'youtube',
          videoId: null, uri: 'https://youtu.be/dQw4w9WgXcQ', caption: 'Tanıtım',
        }}
      />,
    ));
    expect(screen.getByTestId('mocked-youtube-dQw4w9WgXcQ')).toBeTruthy();
  });
});