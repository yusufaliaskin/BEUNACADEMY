import React from 'react';
import { useRouter } from 'expo-router';
import { CourseRevisionQueueScreen } from '@/features/studio/ui/CourseRevisionQueueScreen';
import { useStudioWorkspace } from '@/providers/StudioWorkspaceContext';

export default function CourseRevisionQueueRoute() {
  const { accountId } = useStudioWorkspace();
  const router = useRouter();
  return <CourseRevisionQueueScreen accountId={accountId}
    onBack={() => {
      if (router.canGoBack()) router.back();
      else router.replace('/studio/review');
    }}
    open={(courseId, revision) => router.push({
      pathname: '/studio/[courseId]/revision', params: { courseId, revision: String(revision) },
    } as never)} />;
}
