import React from 'react';
import { render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err } from '@/contracts/errors';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { ProjectDetailScreen } from '@/features/learning/ui/ProjectDetailScreen';
import { QuizHistoryDetailScreen } from '@/features/assessment/ui/QuizHistoryDetailScreen';

const mockProjectGet = jest.fn();
const mockReadReceipt = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@/providers/AppServicesProvider', () => ({
  useOptionalAppServices: () => ({
    miniProjects: {
      get: (...args: unknown[]) => mockProjectGet(...args),
      saveProgress: jest.fn(),
    },
    assessment: {
      readReceipt: (...args: unknown[]) => mockReadReceipt(...args),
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

describe('V19-32 ProjectDetailScreen & QuizHistoryDetailScreen not-found vs error distinction', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('ProjectDetailScreen distinguishes NOT_FOUND from network error', async () => {
    mockProjectGet.mockResolvedValueOnce(
      err(new AppError({ code: 'NOT_FOUND', messageKey: 'not_found', safeMessage: 'Proje bulunamadı.', retryable: false })),
    );
    await wrap(<ProjectDetailScreen slug="missing-proj" />);
    await waitFor(() => expect(screen.getByText('Proje bulunamadı')).toBeTruthy());
    expect(screen.queryByText('Tekrar dene')).toBeNull();
  });

  it('ProjectDetailScreen shows retryable error title for network failure', async () => {
    mockProjectGet.mockResolvedValueOnce(
      err(new AppError({ code: 'NETWORK', messageKey: 'net', safeMessage: 'Bağlantı kurulamadı.', retryable: true })),
    );
    await wrap(<ProjectDetailScreen slug="proj-1" />);
    await waitFor(() => expect(screen.getByText('Proje yüklenemedi')).toBeTruthy());
    expect(screen.getByText('Tekrar dene')).toBeTruthy();
  });

  it('QuizHistoryDetailScreen distinguishes network error from Sonuç bulunamadı', async () => {
    mockReadReceipt.mockResolvedValueOnce(
      err(new AppError({ code: 'NETWORK', messageKey: 'net', safeMessage: 'Sunucuya ulaşılamadı.', retryable: true })),
    );
    await wrap(<QuizHistoryDetailScreen attemptId="att-1" quizId="q1" courseId="c1" lessonId="l1" quizTitle="Quiz 1" />);
    await waitFor(() => expect(screen.getByText('Sonuç yüklenemedi')).toBeTruthy());
    expect(screen.queryByText('Sonuç bulunamadı')).toBeNull();
    expect(screen.getByText('Tekrar dene')).toBeTruthy();
  });
});
