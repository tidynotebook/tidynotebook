import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import { returnedNotesMessage } from '../lib/returned-notes.ts';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  dismissRoleChange,
  returned,
}: {
  readonly workspaceId: string;
  readonly dismissRoleChange: (() => void) | undefined;
  readonly returned: {
    readonly count: number;
    readonly dismiss: () => void;
  };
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
      {returned.count === 0 ? null : (
        <Toast
          message={returnedNotesMessage(returned.count)}
          onDismiss={returned.dismiss}
        />
      )}
      <WorkspaceRecoveryToast />
    </ToastStack>
  );
}
