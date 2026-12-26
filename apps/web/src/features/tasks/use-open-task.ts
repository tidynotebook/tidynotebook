import { useEffect, useState } from 'react';
import type { Task } from '@tidynotebook/core';
import { taskKey, type CompletionFeedback } from './completion-feedback.ts';
import {
  openableTask,
  taskDuringCompletion,
  type LinkedTask,
} from './open-task.ts';

/**
 * The requested task for the details panel. A task that this device does not
 * hold in full comes from the server, which also checks the access to it.
 */
export function useOpenTask({
  workspaceId,
  requestedTask,
  fromNotification,
  navigation,
  accountId,
  knownTasks,
  attempts,
  member,
  reading,
}: {
  workspaceId: string;
  requestedTask: string | null | undefined;
  fromNotification: boolean;
  /** The key of the history entry. Each navigation checks the task again. */
  navigation: string;
  accountId: string;
  knownTasks: ReadonlyMap<string, Task>;
  attempts: CompletionFeedback['attempts'];
  /** Whether the person has a role in the workspace. */
  member: boolean;
  /** Whether the device still reads its tasks. */
  reading: boolean;
}) {
  const cached = requestedTask
    ? knownTasks.get(workspaceId + requestedTask)
    : undefined;
  const local = fromNotification ? undefined : cached;
  const needsRead = !local?.createdAt && member && !reading;
  const [attempt, retry] = useState(0);
  const [answer, setAnswer] = useState<LinkedTask | null>(null);
  useEffect(() => {
    if (!needsRead || !requestedTask) return;
    const controller = new AbortController();
    function finish(task: Task | null, retryable = false) {
      if (!controller.signal.aborted)
        setAnswer({ retryable, navigation, accountId, task });
    }
    void import('./verify-task-link.ts')
      .then(({ verifyTaskLink }) =>
        verifyTaskLink(workspaceId, requestedTask, controller.signal, finish),
      )
      .catch(() => finish(null, true));
    return () => controller.abort();
  }, [accountId, navigation, attempt, needsRead, requestedTask, workspaceId]);
  const linked =
    member &&
    answer?.navigation === navigation &&
    answer.accountId === accountId
      ? answer
      : null;
  const task = openableTask(cached, linked, fromNotification);
  const { selected, checking } = taskDuringCompletion(
    task,
    task && attempts.get(taskKey(task)),
  );
  return {
    selected,
    checking,
    createdAt: selected?.createdAt ?? linked?.task?.createdAt,
    /** The task of the address is in Trash. */
    isTrashed: !!task?.trashedAt,
    /** The server refused the task or did not answer. */
    refused: requestedTask && !local && !selected ? linked : null,
    retry: () => retry((value) => value + 1),
  };
}
