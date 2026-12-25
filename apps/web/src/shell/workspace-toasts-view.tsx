import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import {
  returnedWorkMessage,
  type ReturnedWork,
} from '../lib/returned-notes.ts';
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
    readonly work: ReturnedWork;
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
      {returned.work.notes + returned.work.tasks === 0 ? null : (
        <Toast
          message={returnedWorkMessage(returned.work)}
          onDismiss={returned.dismiss}
        />
      )}
      <WorkspaceRecoveryToast />
    </ToastStack>
  );
}
