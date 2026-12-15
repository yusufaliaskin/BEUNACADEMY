import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render } from '@testing-library/react-native';
import { QuizPracticeScreen } from '@/features/assessment/ui/QuizPracticeScreen';
import { LikedCoursesScreen } from '@/features/course-likes/ui/LikedCoursesScreen';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
};

jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/providers/AppServicesProvider', () => ({ useOptionalAppServices: () => null }));
jest.mock('@/features/learning/hooks/useAccountQueryScope', () => ({
  usePersonalAccountScope: () => ({ accountId: null, canAccessPersonalData: false, isOfflineCached: false }),
}));
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({ session: null, status: 'unauthenticated' }),
}));
jest.mock('@/hooks/useOnlineStatus', () => ({ useOnlineStatus: () => true }));
jest.mock('@/features/course-likes/data/supabaseCourseLikeRepository', () => ({
  SupabaseCourseLikeRepository: class {},
}));
jest.mock('@/features/course-likes/providers/CourseLikeProvider', () => ({
  useLikedCourses: () => ({
    data: [],
    isLoading: false,
    isError: false,
    error: null,
    refetch: jest.fn(),
  }),
}));

beforeEach(() => {
  mockRouter.push.mockReset();
  mockRouter.replace.mockReset();
  mockRouter.back.mockReset();
});

async function renderWithClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

test('practice screen asks for a sign-in and offers the sign-in route when no account is bound', async () => {
  const view = await renderWithClient(<QuizPracticeScreen quizId="quiz-1" attemptId="attempt-1" />);
  expect(view.getByText('Devam etmek için kurumsal hesabınızla oturum açın.')).toBeTruthy();
  await fireEvent.press(view.getByText('Giriş Yap'));
  expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/login');
});

test('liked courses screen offers a sign-in route instead of a dead-end message', async () => {
  const view = await renderWithClient(<LikedCoursesScreen />);
  await fireEvent.press(view.getByText('Giriş Yap'));
  expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/login');
});
