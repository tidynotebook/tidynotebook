import { useLayoutEffect } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useNow } from '../../shell/now.ts';
import type { CompletionHistory } from './completed.ts';
import type { CompletionFeedback } from './completion-feedback.ts';
import type { ChangeNotices } from './use-change-notice.ts';
import type { taskLists } from './lists.ts';
import { useTaskScope } from './scope.ts';
import { useTaskDirectory } from './task-directory.ts';
import { taskOfAddress, type TaskAddress } from './task-path.ts';
import { useTaskListSort } from './use-list-sort.ts';
import { useOpenTask } from './use-open-task.ts';
import { useTaskRows } from './use-task-rows.ts';
import type { useTasks } from './use-tasks.ts';

export type TaskListInput = {
  workspaceId: string;
  list: (typeof taskLists)[number];
  feedback: CompletionFeedback;
  /** The message about the last change, which the lists share. */
  change: ChangeNotices;
  view: ReturnType<typeof useTasks>;
  /** The older completions, for the completed list only. */
  history?: CompletionHistory | undefined;
};

/** What the page of a list reads: its rows and the task that is open. */
export function useTaskListData({
  workspaceId,
  list,
  feedback,
  view,
  history,
}: TaskListInput) {
  const now = useNow();
  const [query] = useSearchParams();
  const { key: navigation } = useLocation();
  const requestedTask = taskOfAddress(useParams().taskId, query.get('task'));
  const requested: TaskAddress | undefined = requestedTask
    ? { workspaceId: query.get('of') ?? workspaceId, taskId: requestedTask }
    : undefined;
  const accountId = view.account?.accountId ?? '';
  const sort = useTaskListSort(list.id);
  const scope = useTaskScope(workspaceId, list.id, view);
  const { known, ...shown } = useTaskRows({
    list: list.id,
    tasks: scope.tasks,
    completions: scope.completions,
    older: history?.items,
    attempts: feedback.attempts,
    account: accountId,
    now,
    zone: view.zone,
    zoneOf: view.zoneOf,
    sort: sort.sort,
  });
  useLayoutEffect(() => {
    feedback.observe(known.tasks, scope.unapplied);
  });
  const open = useOpenTask({
    requested,
    fromNotification: query.get('notification') === '1',
    navigation,
    accountId,
    knownTasks: known.tasks,
    kept: scope.kept,
    attempts: feedback.attempts,
    member:
      !!view.role &&
      (requested?.workspaceId === workspaceId ||
        scope.roles.has(requested?.workspaceId ?? '')),
    reading: view.reading,
  });

  return {
    now,
    navigation,
    requested,
    accountId,
    sort,
    scope,
    directory: useTaskDirectory(),
    known,
    open,
    ...shown,
  };
}
