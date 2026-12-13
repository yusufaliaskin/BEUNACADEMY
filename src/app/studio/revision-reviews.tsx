import React from 'react';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { CourseRevisionQueueScreen } from '@/features/studio/ui/CourseRevisionQueueScreen';
import { useStudioWorkspace } from '@/providers/StudioWorkspaceContext';

export default function CourseRevisionQueueRoute() {
  const { accountId } = useStudioWorkspace();
  const router = useRouter();
  return <CourseRevisionQueueScreen accountId={accountId}
    onBack={() => safeBack(router, '/studio/review')}
    open={(courseId, revision) => router.push({
      pathname: '/studio/[courseId]/revision', params: { courseId, revision: String(revision) },
    } as never)} />;
}
