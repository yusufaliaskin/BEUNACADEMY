import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { QuizPracticeScreen } from '@/features/assessment/ui/QuizPracticeScreen';

export default function QuizPracticeRoute() {
  const { id, attemptId } = useLocalSearchParams<{ id?: string; attemptId?: string }>();
  return <QuizPracticeScreen quizId={id ?? ''} attemptId={attemptId ?? ''} />;
}
