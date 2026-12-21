import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { QuizResultScreen } from '@/features/assessment/ui/QuizResultScreen';

export default function QuizResultRoute() {
  const { id, clientAttemptId, attemptId, courseId, lessonId, nextLessonId } = useLocalSearchParams<{
    id?: string;
    clientAttemptId?: string;
    attemptId?: string;
    courseId?: string;
    lessonId?: string;
    nextLessonId?: string;
  }>();

  return (
    <QuizResultScreen
      quizId={id ?? ''}
      clientAttemptId={clientAttemptId ?? attemptId}
      courseId={courseId}
      lessonId={lessonId}
      nextLessonId={nextLessonId}
    />
  );
}
