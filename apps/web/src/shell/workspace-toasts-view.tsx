import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import { strandTask } from '../features/tasks/coming-task.ts';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  task,
  dismissRoleChange,
}: {
  readonly workspaceId: string;
  /** The words of tasks that no page took. */
  readonly task: string;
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
      {task ? (
        <Toast
          message={`Not added yet: "${task.trim().replace(/\n+/g, '", "')}". The next "Add task" gets these words.`}
          onDismiss={() => strandTask('')}
        />
      ) : null}
      <WorkspaceRecoveryToast />
    </ToastStack>
  );
}
