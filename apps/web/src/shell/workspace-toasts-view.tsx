import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  dismissRoleChange,
}: {
  readonly workspaceId: string;
  readonly dismissRoleChange: (() => void) | undefined;
}): ReactNode {
  return (
    <ToastStack>
      <WorkspaceJoinedToast workspaceId={workspaceId} />
      {dismissRoleChange ? (
        <Toast
          message="Your role changed to Viewer. Editing is off."
          onDismiss={dismissRoleChange}
        />
      ) : null}
      <WorkspaceRecoveryToast />
    </ToastStack>
  );
}
