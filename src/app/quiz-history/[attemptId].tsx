import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { QuizHistoryDetailScreen } from '@/features/assessment/ui/QuizHistoryDetailScreen';

export default function QuizHistoryDetailRoute() {
  const { attemptId, quizId, courseId, lessonId, quizTitle } = useLocalSearchParams<{
    attemptId?: string;
    quizId?: string;
    courseId?: string;
    lessonId?: string;
    quizTitle?: string;
  }>();
  return (
    <QuizHistoryDetailScreen
      attemptId={attemptId ?? ''}
      quizId={quizId ?? ''}
      courseId={courseId ?? ''}
      lessonId={lessonId ?? ''}
      quizTitle={quizTitle ?? 'Sınav Sonucu'}
    />
  );
}
