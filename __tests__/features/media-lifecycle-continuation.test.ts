import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { ok } from '@/contracts/errors';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { LessonVideoField } from '@/features/media/ui/LessonVideoField';
import { pickCourseVideo, uploadCourseVideo } from '@/features/media/services/courseMedia';

const mockAccountScope = new AccountScopeManager();
jest.mock('@/providers/AppServicesProvider', () => ({ useOptionalAppServices: () => ({ accountScope: mockAccountScope }) }));

jest.mock('@/features/media/services/courseMedia', () => ({
  isStorageMediaUri: () => false,
  pickCourseVideo: jest.fn(),
  uploadCourseVideo: jest.fn(),
}));
jest.mock('@/features/media/ui/LessonVideoPlayer', () => ({ LessonVideoPlayer: () => null }));
jest.mock('@/features/media/ui/YouTubePlayer', () => ({ YouTubePlayer: () => null }));
jest.mock('@/design-system/primitives', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { Text, Pressable, View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Text,
    Progress: View,
    Button: ({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) =>
      ReactActual.createElement(Pressable, { onPress, testID }, ReactActual.createElement(Text, null, label)),
  };
});

describe('media field lifecycle', () => {
  const video = { uri: 'file:///video.mp4', name: 'video.mp4', mimeType: 'video/mp4', sizeBytes: 10 };
  let consoleErrorSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy = jest.spyOn(console, 'error');
  });

  afterEach(async () => {
    await act(async () => {
      mockAccountScope.transitionAccount(null);
    });
    const actWarnings = consoleErrorSpy.mock.calls
      .map((args: unknown[]) => args.map(String).join(' '))
      .filter((msg: string) => msg.includes('act('));
    consoleErrorSpy.mockRestore();
    expect(actWarnings).toEqual([]);
  });

  it('ignores a pending picker result after the lesson changes', async () => {
    let finish!: (value: ReturnType<typeof ok<typeof video>>) => void;
    jest.mocked(pickCourseVideo).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const onUriChange = jest.fn();
    const view = await render(React.createElement(LessonVideoField, { courseId: 'course', lessonId: 'one', value: '', onUriChange }));
    await fireEvent.press(view.getByTestId('lesson-video-upload'));
    await view.rerender(React.createElement(LessonVideoField, { courseId: 'course', lessonId: 'two', value: '', onUriChange }));
    await act(async () => { finish(ok(video)); });
    expect(uploadCourseVideo).not.toHaveBeenCalled();
    expect(onUriChange).not.toHaveBeenCalled();
  });

  it('cancels an upload and discards its result when the account changes', async () => {
    mockAccountScope.transitionAccount('account-a');
    jest.mocked(pickCourseVideo).mockResolvedValue(ok(video));
    let finish!: (value: ReturnType<typeof ok<{ storageUri: string; path: string; sizeBytes: number; mimeType: string }>>) => void;
    const cancel = jest.fn();
    jest.mocked(uploadCourseVideo).mockReturnValue({ cancel, promise: new Promise((resolve) => { finish = resolve; }) });
    const onUriChange = jest.fn();
    const view = await render(React.createElement(LessonVideoField, { courseId: 'course', lessonId: 'one', value: '', onUriChange }));
    await fireEvent.press(view.getByTestId('lesson-video-upload'));
    await act(async () => { mockAccountScope.transitionAccount('account-b'); });
    await act(async () => { finish(ok({ storageUri: 'storage://course-media/a', path: 'a', sizeBytes: 10, mimeType: 'video/mp4' })); });
    expect(cancel).toHaveBeenCalled();
    expect(onUriChange).not.toHaveBeenCalled();
    expect(view.queryByText('video.mp4')).toBeNull();
  });
});
