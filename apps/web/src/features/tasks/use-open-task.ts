import { useEffect, useState } from 'react';
import type { Task } from '@tidynotebook/core';
import { taskKey, type CompletionFeedback } from './completion-feedback.ts';
import {
  openableTask,
  taskDuringCompletion,
  type LinkedTask,
} from './open-task.ts';

import type { TaskAddress } from './task-path.ts';

/**
 * The task of the list. A completed task that only the list keeps can be gone:
 * the panel holds it until the next one opens, and a later visit gets nothing.
 */
function useListedTask(
  key: string | undefined,
  navigation: string,
  knownTasks: ReadonlyMap<string, Task>,
  kept: ReadonlySet<string> | undefined,
) {
  const isKept = key !== undefined && kept?.has(key) === true;
  const [shown, setShown] = useState<string | null>(null);
  const next = key === undefined ? null : isKept ? shown : navigation;
  if (next !== shown) setShown(next);
  return key === undefined || (isKept && next !== navigation)
    ? undefined
    : knownTasks.get(key);
}

/**
 * The requested task for the details panel. A task that this device does not
 * hold in full comes from the server, which also checks the access to it.
 */
export function useOpenTask({
  requested,
  fromNotification,
  navigation,
  accountId,
  knownTasks,
  kept,
  attempts,
  member,
  reading,
}: {
  requested: TaskAddress | undefined;
  fromNotification: boolean;
  /** The key of the history entry. Each navigation checks the task again. */
  navigation: string;
  accountId: string;
  knownTasks: ReadonlyMap<string, Task>;
  /** The completed tasks that the list keeps, but that can be gone. */
  kept: ReadonlySet<string> | undefined;
  attempts: CompletionFeedback['attempts'];
  /** Whether the person has a role in the workspace of the task. */
  member: boolean;
  /** Whether the device still reads its tasks. */
  reading: boolean;
}) {
  const { workspaceId, taskId } = requested ?? {};
  const cached = useListedTask(
    workspaceId && taskId ? workspaceId + taskId : undefined,
    navigation,
    knownTasks,
    kept,
  );
  const local = fromNotification ? undefined : cached;
  const needsRead = !local?.createdAt && member && !reading;
  const [attempt, retry] = useState(0);
  const [answer, setAnswer] = useState<LinkedTask | null>(null);
  useEffect(() => {
    if (!needsRead || !workspaceId || !taskId) return;
    const controller = new AbortController();
    function finish(task: Task | null, retryable = false) {
      if (!controller.signal.aborted)
        setAnswer({ retryable, navigation, accountId, task });
    }
    void import('./verify-task-link.ts')
      .then(({ verifyTaskLink }) =>
        verifyTaskLink(workspaceId, taskId, controller.signal, finish),
      )
      .catch(() => finish(null, true));
    return () => controller.abort();
  }, [accountId, navigation, attempt, needsRead, taskId, workspaceId]);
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
    refused: taskId && !local && !selected ? linked : null,
    retry: () => retry((value) => value + 1),
  };
}
