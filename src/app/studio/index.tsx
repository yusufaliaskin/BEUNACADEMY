import React from 'react';
import { AdminWorkspaceScreen, InstructorWorkspaceScreen } from '@/features/studio/ui/StudioWorkspaces';
import { useStudioWorkspace } from '@/providers/StudioWorkspaceContext';

export default function StudioRoute() {
  const { accountId, role } = useStudioWorkspace();
  return role === 'admin'
    ? <AdminWorkspaceScreen accountId={accountId} />
    : <InstructorWorkspaceScreen accountId={accountId} />;
}
