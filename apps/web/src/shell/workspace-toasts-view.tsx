import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import type { LostWords } from '../lib/note-typing.ts';
import { LostWordsToast } from './lost-words-toast.tsx';
import type { UnsavedTask } from '../features/tasks/unsaved-tasks.ts';
import { returnedNotesMessage } from '../lib/returned-notes.ts';
import { UnsavedTasksToast } from './unsaved-tasks-toast.tsx';
import { SecondDayToast } from './second-day-toast.tsx';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  lost,
  tasks,
  dayNotes,
  dismissRoleChange,
  returned,
}: {
  readonly workspaceId: string;
  readonly lost: LostWords | null;
  /** The words of tasks that no store holds. */
  readonly tasks: readonly UnsavedTask[];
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
      {lost === null ? null : (
        <LostWordsToast lost={lost} isHere={lost.workspaceId === workspaceId} />
      )}
      <WorkspaceJoinedToast workspaceId={workspaceId} />
      {dismissRoleChange ? (
        <Toast
          message="Your role changed to Viewer. Editing is off."
          onDismiss={dismissRoleChange}
        />
      ) : null}
      <UnsavedTasksToast workspaceId={workspaceId} tasks={tasks} />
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
