import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, ok } from '@/contracts/errors';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { LearningStatsScreen } from '@/features/learning/ui/LearningStatsScreen';
import { ProfileScreen } from '@/features/profile/ui/ProfileScreen';

const mockGetLearningStats = jest.fn();
const mockGetStudyProgress = jest.fn();
const mockGetStudyMinutesByDay = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({
    status: 'authenticated',
    session: { user: { id: 'user-1', email: 'test@beun.edu.tr', providers: ['email'] } },
    signOutLocal: jest.fn(),
  }),
}));

jest.mock('@/features/learning/hooks/useAccountQueryScope', () => ({
  ...jest.requireActual<typeof import('@/features/learning/hooks/useAccountQueryScope')>('@/features/learning/hooks/useAccountQueryScope'),
  usePersonalAccountScope: () => ({
    accountId: 'user-1',
    canAccessPersonalData: true,
  }),
}));

jest.mock('@/features/learning/data/learningInsightsRepository', () => ({
  getLearningStats: (...args: unknown[]) => mockGetLearningStats(...args),
  getStudyProgress: (...args: unknown[]) => mockGetStudyProgress(...args),
  getStudyMinutesByDay: (...args: unknown[]) => mockGetStudyMinutesByDay(...args),
}));

function wrap(ui: React.ReactElement) {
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
          {ui}
        </ThemeProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

describe('LearningStatsScreen & ProfileScreen (A02-NEW-05)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStudyProgress.mockResolvedValue(null);
    mockGetStudyMinutesByDay.mockResolvedValue({});
  });

  it('LearningStatsScreen surfaces learning.statsUnavailable safeMessage and retries', async () => {
    const msg = 'İstatistikler şu anda yüklenemedi. Lütfen tekrar deneyin.';
    mockGetLearningStats
      .mockRejectedValueOnce(new AppError({ code: 'UNKNOWN', messageKey: 'learning.statsUnavailable', safeMessage: msg, retryable: true }))
      .mockResolvedValueOnce({
        enrolledCourses: 2,
        activeCourses: 1,
        completedCourses: 1,
        averagePercent: 50,
        completedLessons: 5,
        inProgressLessons: 2,
        quizAttempts: 3,
        finalAttempts: 1,
      });

    await wrap(<LearningStatsScreen />);

    await waitFor(() => expect(screen.getByText(msg)).toBeTruthy());
    await fireEvent.press(screen.getByText('Tekrar dene'));
    await waitFor(() => expect(screen.getByText('%50')).toBeTruthy());
    expect(mockGetLearningStats).toHaveBeenCalledTimes(2);
  });

  it('ProfileScreen shows accessible summary error and retry instead of silent placeholders when stats fail', async () => {
    const msg = 'İstatistikler şu anda yüklenemedi. Lütfen tekrar deneyin.';
    mockGetLearningStats
      .mockRejectedValueOnce(new AppError({ code: 'UNKNOWN', messageKey: 'learning.statsUnavailable', safeMessage: msg, retryable: true }))
      .mockResolvedValueOnce({
        enrolledCourses: 2,
        activeCourses: 1,
        completedCourses: 1,
        averagePercent: 50,
        completedLessons: 5,
        inProgressLessons: 2,
        quizAttempts: 3,
        finalAttempts: 1,
      });

    const profileRepo = {
      getProfile: jest.fn().mockResolvedValue(ok({
        id: 'user-1',
        displayName: 'Ayşe Yılmaz',
        username: 'ayse',
        role: 'user',
        avatarUrl: null,
        bio: null,
        preferredLanguage: 'tr',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      })),
    } as never;

    await wrap(<ProfileScreen profileRepo={profileRepo} accountId="user-1" />);

    await waitFor(() => expect(screen.getByText(msg)).toBeTruthy());
    expect(screen.getByText(msg).props.accessibilityRole).toBe('alert');
    await fireEvent.press(screen.getByTestId('profile-summary-retry'));
    await waitFor(() => expect(mockGetLearningStats).toHaveBeenCalledTimes(2));
  });
});
