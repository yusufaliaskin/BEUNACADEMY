import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok } from '@/contracts/errors';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { LearningPathDetailScreen } from '@/features/learning/ui/LearningPathDetailScreen';

const mockGet = jest.fn();
const mockEnroll = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@/providers/AppServicesProvider', () => ({
  useOptionalAppServices: () => ({
    learningPaths: {
      get: (...args: unknown[]) => mockGet(...args),
      enroll: (...args: unknown[]) => mockEnroll(...args),
    },
  }),
}));

jest.mock('@/features/learning/hooks/useAccountQueryScope', () => ({
  ...jest.requireActual<typeof import('@/features/learning/hooks/useAccountQueryScope')>('@/features/learning/hooks/useAccountQueryScope'),
  usePersonalAccountScope: () => ({
    accountId: 'user-1',
    canAccessPersonalData: true,
  }),
}));

function renderPath() {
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
          <LearningPathDetailScreen pathId="path-1" />
        </ThemeProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

const basePath = {
  id: 'path-1',
  slug: 'python-yolu',
  title: 'Python Yolu',
  subtitle: 'Sıfırdan ileri seviyeye',
  description: 'Açıklama',
  level: 'beginner',
  courseCount: 3,
  completedCourses: 0,
  percent: 0,
  enrollmentStatus: null,
  purpose: null,
  audience: null,
  prerequisites: [],
  skills: [],
  nextSteps: null,
  courses: [
    {
      id: 'c1',
      title: 'Python 101',
      category: { id: 'cat-1', name: 'Yazılım' },
      completedLessons: 0,
      totalLessons: 5,
      percent: 0,
      completed: false,
    },
  ],
};

describe('LearningPathDetailScreen (UI4-SWEEP-1)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reports partial course availability when courseCount exceeds visible courses without dropping valid courses', async () => {
    mockGet.mockResolvedValueOnce(ok(basePath));

    await renderPath();

    await waitFor(() => expect(screen.getByTestId('learning-path-course-c1')).toBeTruthy());
    expect(screen.getByTestId('learning-path-partial-notice')).toBeTruthy();
  });

  it('invalidates account-scoped path detail query after enroll succeeds', async () => {
    mockGet
      .mockResolvedValueOnce(ok({ ...basePath, courseCount: 1 }))
      .mockResolvedValueOnce(ok({ ...basePath, courseCount: 1, enrollmentStatus: 'active' }));
    mockEnroll.mockResolvedValueOnce(ok({ pathId: 'path-1' }));

    await renderPath();

    await fireEvent.press(await waitFor(() => screen.getByTestId('learning-path-primary')));
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  });

  it('renders enroll error with alert accessibilityRole', async () => {
    mockGet.mockResolvedValueOnce(ok({ ...basePath, courseCount: 1 }));
    mockEnroll.mockResolvedValueOnce(
      err(new AppError({ code: 'NETWORK', messageKey: 'net', safeMessage: 'Yola katılım başarısız.', retryable: true })),
    );

    await renderPath();

    await fireEvent.press(await waitFor(() => screen.getByTestId('learning-path-primary')));
    await waitFor(() => expect(screen.getByText('Yola katılım başarısız.')).toBeTruthy());
    expect(screen.getByText('Yola katılım başarısız.').props.accessibilityRole).toBe('alert');
  });
});
