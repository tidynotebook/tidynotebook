import { useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import { useWorkspace, writeAccessIn } from '../app/workspace.ts';
import {
  dropStrandedTasks,
  wordsOfTasks,
  type UnsavedTask,
} from '../features/tasks/unsaved-tasks.ts';
import { copyText } from '../platform.ts';

/** Words for a workspace where the person cannot write any more. */
function RefusedTasks({
  tasks,
  name,
}: {
  readonly tasks: readonly UnsavedTask[];
  readonly name: string | undefined;
}): ReactNode {
  const [copied, setCopied] = useState('');
  const words = tasks
    .map(({ line, description }) => `${line}\n${description}`.trim())
    .join('\n');
  return (
    <Toast
      message={`Not added: ${wordsOfTasks(tasks)}. You can no longer add tasks to ${name === undefined ? 'the workspace that you chose' : `“${name}”`}. Copy the words that you need.`}
      onDismiss={() => dropStrandedTasks(tasks)}
    >
      <Button
        size="compact"
        variant="secondary"
        onClick={() =>
          void copyText(words).then((done) => setCopied(done ? words : ''))
        }
        doneText={copied === words && 'Copied'}
      >
        Copy
      </Button>
    </Toast>
  );
}

/** The words of tasks that no store holds: the new ones, and the changes. */
export function UnsavedTasksToast({
  workspaceId,
  tasks,
}: {
  readonly workspaceId: string;
  readonly tasks: readonly UnsavedTask[];
}): ReactNode {
  const { state } = useWorkspace();
  const workspaces = state.status === 'ready' ? state.workspaces : null;
  const isViewer = writeAccessIn(state, workspaceId) === false;
  const viewerNote =
    'You are a viewer in this workspace. Copy the words that you need.';
  const isRefused = ({ target }: UnsavedTask) =>
    target !== undefined && workspaces && !writeAccessIn(state, target);
  const added = tasks.filter((task) => !task.isEdit && !isRefused(task));
  const edited = tasks.filter(({ isEdit }) => isEdit);
  const targets = new Set(tasks.filter(isRefused).map(({ target }) => target));
  return (
    <>
      {[...targets].map((target) => (
        <RefusedTasks
          key={target}
          tasks={tasks.filter((task) => task.target === target)}
          name={workspaces?.find((space) => space.workspaceId === target)?.name}
        />
      ))}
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
