import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { StudioCourseScreen } from '@/features/studio/ui/StudioCourseScreen';
import { useStudioWorkspace } from '@/providers/StudioWorkspaceContext';

export default function StudioCourseRoute() {
  const { courseId } = useLocalSearchParams<{ courseId?: string }>();
  const { role } = useStudioWorkspace();
  return <StudioCourseScreen courseId={courseId ?? ''} role={role} />;
}
