import React from 'react';
import { InstructorContentScreen } from '@/features/studio/ui/StudioWorkspaces';
import { useStudioWorkspace } from '@/providers/StudioWorkspaceContext';

export default function InstructorContentRoute() {
  const { accountId } = useStudioWorkspace();
  return <InstructorContentScreen accountId={accountId} />;
}
