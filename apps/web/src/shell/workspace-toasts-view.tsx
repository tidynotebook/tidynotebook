import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import { strandTask } from '../features/tasks/coming-task.ts';
import { returnedNotesMessage } from '../lib/returned-notes.ts';
import { SecondDayToast } from './second-day-toast.tsx';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  task,
  dayNotes,
  dismissRoleChange,
  returned,
}: {
  readonly workspaceId: string;
  /** The words of tasks that no page took. */
  readonly task: string;
  /** The second notes of a day, as this device keeps them. */
  readonly dayNotes: string;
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
      {task ? (
        <Toast
          message={`Not added yet: "${task.trim().replace(/\n+/g, '", "')}". The next "Add task" gets these words.`}
          onDismiss={() => strandTask('')}
        />
      ) : null}
      {dayNotes === '' ? null : (
        <SecondDayToast workspaceId={workspaceId} stored={dayNotes} />
      )}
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
