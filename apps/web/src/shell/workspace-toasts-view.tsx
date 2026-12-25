import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { buttonClassName, Toast, ToastStack } from '@tidynotebook/ui';
import { hasReturnedWork, type ReturnedWork } from '../lib/returned-notes.ts';
import { returnedWorkMessage } from '../lib/returned-work-message.ts';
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
      {!hasReturnedWork(returned.work) ? null : (
        <Toast
          message={returnedWorkMessage(returned.work)}
          onDismiss={returned.dismiss}
        >
          {returned.work.kept > 0 ? (
            <Link
              className={buttonClassName({
                variant: 'secondary',
                size: 'compact',
              })}
              to={`/w/${workspaceId}/attention`}
            >
              Show
            </Link>
          ) : null}
        </Toast>
      )}
      <WorkspaceRecoveryToast />
    </ToastStack>
  );
}
