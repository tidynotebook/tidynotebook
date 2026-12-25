import type { ReactNode } from 'react';
import { Toast } from '@tidynotebook/ui';
import { useWorkspaceRole } from '../app/workspace.ts';
import {
  dropStrandedTasks,
  wordsOfTasks,
  type UnsavedTask,
} from '../features/tasks/unsaved-tasks.ts';

/** The words of tasks that no store holds: the new ones, and the changes. */
export function UnsavedTasksToast({
  workspaceId,
  tasks,
}: {
  readonly workspaceId: string;
  readonly tasks: readonly UnsavedTask[];
}): ReactNode {
  const isViewer = useWorkspaceRole(workspaceId) === 'viewer';
  const viewerNote =
    'You are a viewer in this workspace. Copy the words that you need.';
  const added = tasks.filter(({ isEdit }) => !isEdit);
  const edited = tasks.filter(({ isEdit }) => isEdit);
  return (
    <>
      {added.length > 0 && (
        <Toast
          message={`Not added yet: ${wordsOfTasks(added)}. ${isViewer ? viewerNote : 'The next "Add task" gets these words.'}`}
          onDismiss={() => dropStrandedTasks(added)}
        />
      )}
      {edited.length > 0 && (
        <Toast
          message={`Not saved: ${wordsOfTasks(edited)}. ${isViewer ? viewerNote : 'Edit the task again to make this change.'}`}
          onDismiss={() => dropStrandedTasks(edited)}
        />
      )}
    </>
  );
}
