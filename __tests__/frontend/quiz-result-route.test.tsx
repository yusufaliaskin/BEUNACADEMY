import React from 'react';
import { render, screen } from '@testing-library/react-native';
import QuizResultRoute from '@/app/quiz/[id]/result';

const mockUseLocalSearchParams = jest.fn();
const mockQuizResultScreen = jest.fn((props: Record<string, unknown>) => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return <Text testID="mock-quiz-result">{String(props.clientAttemptId ?? '')}</Text>;
});

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockUseLocalSearchParams(),
}));

jest.mock('@/features/assessment/ui/QuizResultScreen', () => ({
  QuizResultScreen: (props: Record<string, unknown>) => mockQuizResultScreen(props),
}));

describe('QuizResultRoute params', () => {
  beforeEach(() => {
    mockUseLocalSearchParams.mockReset();
    mockQuizResultScreen.mockClear();
  });

  it('prefers clientAttemptId over attemptId', async () => {
    mockUseLocalSearchParams.mockReturnValue({
      id: 'quiz-1',
      clientAttemptId: 'client-1',
      attemptId: 'legacy-1',
    });
    await render(<QuizResultRoute />);
    expect(screen.getByTestId('mock-quiz-result').props.children).toBe('client-1');
  });

  it('falls back to attemptId when clientAttemptId is absent', async () => {
    mockUseLocalSearchParams.mockReturnValue({
      id: 'quiz-1',
      attemptId: 'legacy-1',
    });
    await render(<QuizResultRoute />);
    expect(screen.getByTestId('mock-quiz-result').props.children).toBe('legacy-1');
  });
});
