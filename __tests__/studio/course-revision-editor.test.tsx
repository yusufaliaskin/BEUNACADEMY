import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { CourseRevisionEditor } from '@/features/studio/ui/CourseRevisionEditor';
import { ok } from '@/contracts/errors';
import { pickCourseVideo, uploadCourseVideo } from '@/features/media/services/courseMedia';
import type { CourseRevisionSnapshot } from '@/features/studio/data/courseRevisionRepository';

jest.mock('@/features/media/ui/LessonVideoPlayer', () => ({
  LessonVideoPlayer: ({ trackProgress }: { trackProgress: boolean }) => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Text testID="revision-video-preview">{trackProgress ? 'tracking' : 'no tracking'}</Text>;
  },
}));

jest.mock('@/features/media/services/courseMedia', () => ({
  ...jest.requireActual('@/features/media/services/courseMedia'),
  pickCourseVideo: jest.fn(),
  uploadCourseVideo: jest.fn(),
}));

function baseSnapshot(): CourseRevisionSnapshot {
  return {
    course: {
      id: 'course-1', title: 'Published course', description: 'A published description that is long enough.',
      difficulty: 'beginner', outcomes_json: [], prerequisites_json: [], cover_key: null,
    },
    modules: [{ id: 'mod-1', course_id: 'course-1', name: 'Module', description: '', position: 1 }],
    lessons: [{
      id: 'lesson-1', module_id: 'mod-1', title: 'Lesson', type: 'reading', position: 1,
      completion_rule: 'view', preview: false, xp_reward: 10, blocks_version: 1,
    }],
    blocks: [{ id: 'block-1', lesson_id: 'lesson-1', type: 'markdown', position: 1, payload_json: { text: 'Body' } }],
    assets: [],
    quizzes: [],
    questions: [],
    options: [],
    finals: [],
    finalQuestions: [],
    finalOptions: [],
    projects: [],
  };
}

function renderEditor(onChange: jest.Mock) {
  return render(
    <ThemeProvider>
      <CourseRevisionEditor snapshot={baseSnapshot()} savedLessonIds={['lesson-1']} disabled={false} onChange={onChange} />
    </ThemeProvider>,
  );
}

function latest(mock: jest.Mock): CourseRevisionSnapshot {
  const calls = mock.mock.calls;
  return calls[calls.length - 1]![0] as CourseRevisionSnapshot;
}

it('adds a module inside the revision snapshot', async () => {
  const onChange = jest.fn();
  await renderEditor(onChange);
  await fireEvent.press(await screen.findByText('Müfredat'));
  await fireEvent.press(await screen.findByTestId('revision-add-module'));
  const next = latest(onChange);
  expect(next.modules).toHaveLength(2);
  expect(next.modules[1]?.id).toMatch(/^mod-/);
  expect(next.modules[1]?.name).toBe('Yeni modül');
});

it.each(['', '-1', '101', '70.5', '50abc'])(
  'rejects invalid quiz and final pass_percent "%s" with inline error instead of clamping',
  async (invalid) => {
    const snapshot = baseSnapshot();
    snapshot.quizzes = [{
      id: 'quiz-1', course_id: 'course-1', lesson_id: 'lesson-1', title: 'Quiz 1',
      time_limit_seconds: null, pass_percent: 70, xp_reward: 25, position: 1, quiz_version: 1, question_count: 0,
    }];
    snapshot.finals = [{
      id: 'final-1', course_id: 'course-1', title: 'Final 1',
      description: '', version: 1, pass_percent: 80, time_limit_seconds: null, published: true,
    }];
    const onChange = jest.fn();
    await render(
      <ThemeProvider>
        <CourseRevisionEditor snapshot={snapshot} savedLessonIds={['lesson-1']} disabled={false} onChange={onChange} />
      </ThemeProvider>,
    );
    await fireEvent.press(await screen.findByText('Sınavlar'));
    const passFields = await screen.findAllByLabelText('Geçme yüzdesi');
    expect(passFields).toHaveLength(2);

    await fireEvent.changeText(passFields[0]!, invalid);
    expect(await screen.findAllByText('0 ile 100 arasında bir tam sayı girin.')).toHaveLength(1);
    expect(onChange).not.toHaveBeenCalled();

    await fireEvent.changeText(passFields[1]!, invalid);
    expect(await screen.findAllByText('0 ile 100 arasında bir tam sayı girin.')).toHaveLength(2);
    expect(onChange).not.toHaveBeenCalled();
  },
);

it.each(['0', '70', '100'])('accepts valid quiz pass_percent "%s"', async (valid) => {
  const snapshot = baseSnapshot();
  snapshot.quizzes = [{
    id: 'quiz-1', course_id: 'course-1', lesson_id: 'lesson-1', title: 'Quiz 1',
    time_limit_seconds: null, pass_percent: 50, xp_reward: 25, position: 1, quiz_version: 1, question_count: 0,
  }];
  const onChange = jest.fn();
  await render(
    <ThemeProvider>
      <CourseRevisionEditor snapshot={snapshot} savedLessonIds={['lesson-1']} disabled={false} onChange={onChange} />
    </ThemeProvider>,
  );
  await fireEvent.press(await screen.findByText('Sınavlar'));
  const passField = await screen.findByLabelText('Geçme yüzdesi');
  await fireEvent.changeText(passField, valid);
  expect(screen.queryByText('0 ile 100 arasında bir tam sayı girin.')).toBeNull();
  expect(latest(onChange).quizzes[0]?.pass_percent).toBe(Number(valid));
});

it('adds lessons, quizzes, finals and mini projects only inside the snapshot', async () => {
  const onChange = jest.fn();
  await renderEditor(onChange);
  await fireEvent.press(await screen.findByText('Müfredat'));
  await fireEvent.press(await screen.findByTestId('revision-add-lesson-mod-1'));
  let next = latest(onChange);
  expect(next.lessons).toHaveLength(2);
  expect(next.lessons[1]?.module_id).toBe('mod-1');
  expect(next.lessons[1]?.id).toMatch(/^lesson-/);

  onChange.mockClear();
  await fireEvent.press(screen.getByText('Sınavlar'));
  await fireEvent.press(await screen.findByTestId('revision-add-quiz'));
  next = latest(onChange);
  expect(next.quizzes).toHaveLength(1);
  expect(next.quizzes[0]?.lesson_id).toBe('lesson-1');

  onChange.mockClear();
  await fireEvent.press(screen.getByTestId('revision-add-final'));
  next = latest(onChange);
  expect(next.finals).toHaveLength(1);
  expect(next.finals[0]?.id).toMatch(/^final-/);
  expect(next.finals[0]?.published).toBe(true);

  onChange.mockClear();
  await fireEvent.press(screen.getByText('Projeler'));
  await fireEvent.press(await screen.findByTestId('revision-add-project'));
  next = latest(onChange);
  expect(next.projects).toHaveLength(1);
  expect(next.projects[0]?.slug).toBe(next.projects[0]?.id);
  expect(next.projects[0]?.title).toBe('Yeni mini proje');
});

beforeEach(() => { jest.clearAllMocks(); });

it('merges a finished upload into the latest draft without losing intervening edits', async () => {
  const video = { uri: 'file:///video.mp4', name: 'video.mp4', mimeType: 'video/mp4', sizeBytes: 10 };
  jest.mocked(pickCourseVideo).mockResolvedValueOnce(ok(video));
  let finish!: (value: ReturnType<typeof ok<{ storageUri: string; path: string; sizeBytes: number; mimeType: string }>>) => void;
  jest.mocked(uploadCourseVideo).mockReturnValueOnce({ cancel: jest.fn(), promise: new Promise((resolve) => { finish = resolve; }) });
  const onChange = jest.fn();
  const view = await render(<ThemeProvider><CourseRevisionEditor snapshot={baseSnapshot()} savedLessonIds={['lesson-1']} disabled={false} onChange={onChange} /></ThemeProvider>);
  await fireEvent.press(screen.getByText('Müfredat'));
  await fireEvent.press(screen.getByLabelText('Dersi düzenle'));
  await fireEvent.press(screen.getByText('Video yükle'));
  const edited = baseSnapshot();
  edited.course.title = 'Changed while uploading';
  await view.rerender(<ThemeProvider><CourseRevisionEditor snapshot={edited} savedLessonIds={['lesson-1']} disabled={false} onChange={onChange} /></ThemeProvider>);
  await act(async () => { finish(ok({ storageUri: 'storage://course-media/video', path: 'video', sizeBytes: 10, mimeType: 'video/mp4' })); });
  expect(latest(onChange).course.title).toBe('Changed while uploading');
  expect(latest(onChange).blocks[1]?.payload_json).toMatchObject({
    uri: 'storage://course-media/video', url: 'storage://course-media/video',
  });
});

it('ignores a picker result when its lesson has been removed', async () => {
  let finish!: (value: ReturnType<typeof ok<{ uri: string; name: string; mimeType: string; sizeBytes: number }>>) => void;
  jest.mocked(pickCourseVideo).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const onChange = jest.fn();
  const view = await render(<ThemeProvider><CourseRevisionEditor snapshot={baseSnapshot()} savedLessonIds={['lesson-1']} disabled={false} onChange={onChange} /></ThemeProvider>);
  await fireEvent.press(screen.getByText('Müfredat'));
  await fireEvent.press(screen.getByLabelText('Dersi düzenle'));
  await fireEvent.press(screen.getByText('Video yükle'));
  const edited = baseSnapshot();
  edited.lessons = [];
  await view.rerender(<ThemeProvider><CourseRevisionEditor snapshot={edited} savedLessonIds={['lesson-1']} disabled={false} onChange={onChange} /></ThemeProvider>);
  await act(async () => { finish(ok({ uri: 'file:///video.mp4', name: 'video.mp4', mimeType: 'video/mp4', sizeBytes: 10 })); });
  expect(uploadCourseVideo).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});


it('cancels an upload when leaving the curriculum and permits another on return', async () => {
  const video = { uri: 'file:///video.mp4', name: 'video.mp4', mimeType: 'video/mp4', sizeBytes: 10 };
  jest.mocked(pickCourseVideo).mockResolvedValue(ok(video));
  const cancel = jest.fn();
  jest.mocked(uploadCourseVideo).mockReturnValue({ cancel, promise: new Promise(() => {}) });
  await renderEditor(jest.fn());
  await fireEvent.press(screen.getByText('Müfredat'));
  await fireEvent.press(screen.getByLabelText('Dersi düzenle'));
  await fireEvent.press(screen.getByText('Video yükle'));
  await fireEvent.press(screen.getByText('Eğitim'));
  expect(cancel).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByText('Müfredat'));
  await fireEvent.press(screen.getByText('Video yükle'));
  expect(uploadCourseVideo).toHaveBeenCalledTimes(2);
});


it('requires saving a new lesson before opening the video picker', async () => {
  const onChange = jest.fn();
  const snapshot = baseSnapshot();
  const view = await render(<ThemeProvider><CourseRevisionEditor snapshot={snapshot} savedLessonIds={[]} disabled={false} onChange={onChange} /></ThemeProvider>);
  await fireEvent.press(screen.getByText('Müfredat'));
  await fireEvent.press(screen.getByLabelText('Dersi düzenle'));
  expect(screen.getByText('Video yüklemek için önce “Taslağı Kaydet” seçeneğini kullanın.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Video yükle'));
  expect(pickCourseVideo).not.toHaveBeenCalled();
  expect(uploadCourseVideo).not.toHaveBeenCalled();
  jest.mocked(pickCourseVideo).mockResolvedValueOnce(ok(null));
  await view.rerender(<ThemeProvider><CourseRevisionEditor snapshot={snapshot} savedLessonIds={['lesson-1']} disabled={false} onChange={onChange} /></ThemeProvider>);
  await fireEvent.press(screen.getByText('Video yükle'));
  expect(pickCourseVideo).toHaveBeenCalledTimes(1);
});


it('opens video preview only on request and unmounts it when leaving the curriculum', async () => {
  const snapshot = baseSnapshot();
  snapshot.blocks.push({ id: 'video-block', lesson_id: 'lesson-1', type: 'video', position: 2,
    payload_json: { provider: 'native', uri: 'storage://course-media/courses/course-1/lesson-1/video.mp4' } });
  await render(<ThemeProvider><CourseRevisionEditor snapshot={snapshot} savedLessonIds={['lesson-1']} disabled={false} onChange={jest.fn()} /></ThemeProvider>);
  await fireEvent.press(screen.getByText('Müfredat'));
  await fireEvent.press(screen.getByLabelText('Dersi düzenle'));
  expect(screen.queryByTestId('revision-video-preview')).toBeNull();
  await fireEvent.press(screen.getByText('Videoyu önizle'));
  expect(screen.getByTestId('revision-video-preview').props.children).toBe('no tracking');
  await fireEvent.press(screen.getByText('Eğitim'));
  expect(screen.queryByTestId('revision-video-preview')).toBeNull();
  await fireEvent.press(screen.getByText('Müfredat'));
  expect(screen.queryByTestId('revision-video-preview')).toBeNull();
});
