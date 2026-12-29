import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { buttonClassName, Toast, ToastStack } from '@tidynotebook/ui';
import type { LostWords } from '../lib/note-typing.ts';
import { forgetLostSetting } from '../lib/lost-setting.ts';
import { LostWordsToast } from './lost-words-toast.tsx';
import type { UnsavedTask } from '../features/tasks/unsaved-tasks.ts';
import { hasReturnedWork, type ReturnedWork } from '../lib/returned-notes.ts';
import { returnedWorkMessage } from '../lib/returned-work-message.ts';
import { UnsavedTasksToast } from './unsaved-tasks-toast.tsx';
import { SecondDayToast } from './second-day-toast.tsx';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  lost,
  tasks,
  setting,
  dayNotes,
  dismissRoleChange,
  returned,
}: {
  readonly workspaceId: string;
  readonly lost: LostWords | null;
  /** The words of tasks that no store holds. */
  readonly tasks: readonly UnsavedTask[];
  /** The texts of Settings that are not saved. */
  readonly setting: string;
  /** The second notes of a day, as this device keeps them. */
  readonly dayNotes: string;
  readonly dismissRoleChange: (() => void) | undefined;
  readonly returned: {
    readonly work: ReturnedWork;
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
      {setting === '' ? null : (
        <Toast
          message={`Not saved: ${setting}. Make the change again in Settings.`}
          onDismiss={() => forgetLostSetting()}
        />
      )}
      <UnsavedTasksToast workspaceId={workspaceId} tasks={tasks} />
      {dayNotes === '' ? null : (
        <SecondDayToast workspaceId={workspaceId} stored={dayNotes} />
      )}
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
