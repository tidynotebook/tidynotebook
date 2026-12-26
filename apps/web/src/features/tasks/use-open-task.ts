import { useEffect, useState } from 'react';
import type { Role, Task } from '@tidynotebook/core';
import { taskKey, type CompletionFeedback } from './completion-feedback.ts';
import {
  openableTask,
  taskDuringCompletion,
  type LinkedTask,
} from './open-task.ts';
import type { TaskAddress } from './task-path.ts';
import { useDeviceCopy } from './use-other-task.ts';
import type { useTasks } from './use-tasks.ts';

/** The person has no access to the workspace of the address. */
const noAccess = { retryable: false };

const answerFor = (
  answer: LinkedTask | null,
  navigation: string,
  accountId: string,
) =>
  answer?.navigation === navigation && answer.accountId === accountId
    ? answer
    : null;

/** Asks the server about a task, one time for each navigation and attempt. */
function useServerTask(
  address: TaskAddress | undefined,
  {
    accountId,
    navigation,
    attempt,
    setAnswer,
  }: {
    accountId: string;
    navigation: string;
    attempt: number;
    setAnswer: (answer: LinkedTask) => void;
  },
) {
  const { workspaceId, taskId } = address ?? {};
  useEffect(() => {
    if (!workspaceId || !taskId) return;
    const controller = new AbortController();
    function finish(task: Task | null, retryable = false, isGone = false) {
      if (!controller.signal.aborted)
        setAnswer({ retryable, isGone, navigation, accountId, task });
    }
    void import('./verify-task-link.ts')
      .then(({ verifyTaskLink }) =>
        verifyTaskLink(workspaceId, taskId, controller.signal, finish),
      )
      .catch(() => finish(null, true));
    return () => controller.abort();
  }, [accountId, navigation, attempt, setAnswer, taskId, workspaceId]);
}

/**
 * The requested task for the details panel. A task that this device does not
 * hold in full comes from the server, which also checks the access to it.
 */
export function useOpenTask({
  workspaceId: pageWorkspaceId,
  requested,
  fromNotification,
  navigation,
  accountId,
  view,
  knownTasks,
  attempts,
  role,
}: {
  workspaceId: string;
  requested: TaskAddress | undefined;
  fromNotification: boolean;
  /** The key of the history entry. Each navigation checks the task again. */
  navigation: string;
  accountId: string;
  /** The tasks of the workspace of the page. */
  view: Pick<
    ReturnType<typeof useTasks>,
    'reading' | 'role' | 'store' | 'zoneOf'
  >;
  knownTasks: ReadonlyMap<string, Task>;
  attempts: CompletionFeedback['attempts'];
  /** The role of the person in the workspace of the task. */
  role: Role | undefined;
}) {
  const [attempt, retry] = useState(0);
  const [answer, setAnswer] = useState<LinkedTask | null>(null);
  // An answer from before the person lost the workspace says nothing later.
  if (!role && answer) setAnswer(null);
  const linked = role ? answerFor(answer, navigation, accountId) : null;
  const { cached, reading, isOld, completions } = useDeviceCopy({
    pageWorkspaceId,
    address: requested,
    accountId,
    role,
    view,
    knownTasks,
    linked,
  });
  const local = fromNotification ? undefined : cached;
  const needsRead = (!local?.createdAt || isOld) && !!role && !reading;
  useServerTask(needsRead ? requested : undefined, {
    accountId,
    navigation,
    attempt,
    setAnswer,
  });
  const task = openableTask(cached, linked, fromNotification);
  const { selected, checking } = taskDuringCompletion(
    task,
    task && attempts.get(taskKey(task)),
  );
  return {
    selected,
    checking,
    createdAt: selected?.createdAt ?? linked?.task?.createdAt,
    /** The completions of a task of another workspace. */
    completions,
    /** The task of the address is in Trash. */
    isTrashed: !!task?.trashedAt,
    /** The server refused the task or did not answer. */
    refused:
      requested && !local && !task
        ? view.role && !role
          ? noAccess
          : linked
        : null,
    retry: () => retry((value) => value + 1),
  };
}
