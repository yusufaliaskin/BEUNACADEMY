import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError } from '@/contracts/errors';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { CourseRevisionScreen } from '@/features/studio/ui/CourseRevisionScreen';

const mockGet = jest.fn();
const mockOpenDraft = jest.fn();
const mockSave = jest.fn();
const mockSubmit = jest.fn();
const mockReview = jest.fn();
const mockPublish = jest.fn();

jest.mock('@/providers/AppServicesProvider', () => ({
  useAppServices: () => ({ accountScope: {} }),
}));

jest.mock('@/features/studio/data/courseRevisionRepository', () => ({
  CourseRevisionRepository: jest.fn().mockImplementation(() => ({
    get: mockGet,
    openDraft: mockOpenDraft,
    save: mockSave,
    submit: mockSubmit,
    review: mockReview,
    publish: mockPublish,
  })),
}));

jest.mock('@/features/studio/ui/CourseRevisionEditor', () => ({
  CourseRevisionEditor: ({ onChange }: { onChange: (next: unknown) => void }) => {
    const ReactActual = jest.requireActual<typeof import('react')>('react');
    const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return ReactActual.createElement(
      Pressable,
      {
        testID: 'mock-revision-edit',
        onPress: () => onChange({
          course: { title: 'Güncel Kurs', subtitle: null, description: null, cover_key: null, difficulty: 'beginner', estimated_minutes: 30, outcomes_json: [], prerequisites_json: [] },
          modules: [],
          lessons: [],
          blocks: [],
          quizzes: [],
          questions: [],
          finals: [],
          finalQuestions: [],
          projects: [],
        }),
      },
      ReactActual.createElement(Text, null, 'Edit Snapshot'),
    );
  },
}));

function renderScreen(props: Partial<React.ComponentProps<typeof CourseRevisionScreen>> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, right: 0, bottom: 0, left: 0 },
        }}
      >
        <ThemeProvider initialPreference="light" initialReduceMotion>
          <CourseRevisionScreen
            accountId="instructor-1"
            courseId="course-1"
            admin={false}
            onBack={jest.fn()}
            {...props}
          />
        </ThemeProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

const sampleDraft = {
  id: 'rev-1',
  courseId: 'course-1',
  revision: 2,
  status: 'draft' as const,
  createdBy: 'instructor-1',
  reviewNote: null,
  live: null,
  snapshot: {
    course: { title: 'Python Temelleri', subtitle: null, description: null, cover_key: null, difficulty: 'beginner', estimated_minutes: 30, outcomes_json: [], prerequisites_json: [] },
    modules: [],
    lessons: [],
    blocks: [],
    quizzes: [],
    questions: [],
    finals: [],
    finalQuestions: [],
    projects: [],
  },
};

describe('CourseRevisionScreen (V19-31)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders initial open-draft card when revision is undefined and opens a draft on press', async () => {
    mockOpenDraft.mockResolvedValueOnce(sampleDraft);
    await renderScreen({ revision: undefined });

    const openBtn = screen.getByTestId('open-revision-draft');
    expect(openBtn).toBeTruthy();

    await fireEvent.press(openBtn);
    await waitFor(() => expect(mockOpenDraft).toHaveBeenCalledWith('course-1'));
    await waitFor(() => expect(screen.getByText('Taslak')).toBeTruthy());
  });

  it('renders error state and retries when detail query fails', async () => {
    mockGet
      .mockRejectedValueOnce(new AppError({ code: 'NETWORK', messageKey: 'net', safeMessage: 'Revizyon verileri yüklenemedi.', retryable: true }))
      .mockResolvedValueOnce(sampleDraft);

    await renderScreen({ revision: 2 });

    await waitFor(() => expect(screen.getByText('Revizyon verileri yüklenemedi.')).toBeTruthy());
    await fireEvent.press(screen.getByText('Tekrar dene'));
    await waitFor(() => expect(screen.getByText('Taslak')).toBeTruthy());
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('saves edited snapshot when Taslağı Kaydet is pressed', async () => {
    mockGet.mockResolvedValueOnce(sampleDraft);
    mockSave.mockResolvedValueOnce(sampleDraft);

    await renderScreen({ revision: 2 });
    await waitFor(() => expect(screen.getByTestId('mock-revision-edit')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('mock-revision-edit'));
    await fireEvent.press(screen.getByTestId('save-revision-draft'));

    await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1));
  });
});
