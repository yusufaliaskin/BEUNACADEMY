import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { CourseRevisionEditor } from '@/features/studio/ui/CourseRevisionEditor';
import type { CourseRevisionSnapshot } from '@/features/studio/data/courseRevisionRepository';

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
      <CourseRevisionEditor snapshot={baseSnapshot()} disabled={false} onChange={onChange} />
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