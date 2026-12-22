import { lazy, Suspense, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { LoadingState } from '@tidynotebook/ui';
import {
  createCompletionFeedback,
  type CompletionFeedback,
} from './completion-feedback.ts';
import { TaskCompletionToast } from './completion-toast.tsx';
import { taskLists } from './lists.ts';
import { TaskListContent } from './task-list-content.tsx';
import { useTasks } from './use-tasks.ts';

const CompletedTaskHistory = lazy(async () => ({
  default: (await import('./completed.ts')).CompletedTaskHistory,
}));

export function TasksView() {
  const params = useParams(),
    workspaceId = params.workspaceId ?? '',
    list = taskLists.find((list) => list.id === params.list) ?? taskLists[1];
  const [, refresh] = useState(0);
  const [feedback] = useState(() =>
    createCompletionFeedback(
      () => refresh((value) => value + 1),
      () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    ),
  );
  useEffect(() => () => feedback.clear(), [feedback]);
  return (
    <>
      <TaskListPage
        key={workspaceId + list.id}
        workspaceId={workspaceId}
        list={list}
        feedback={feedback}
      />
      <TaskCompletionToast feedback={feedback} />
    </>
  );
}

function TaskListPage(props: {
  workspaceId: string;
  list: (typeof taskLists)[number];
  feedback: CompletionFeedback;
}) {
  const view = useTasks(props.workspaceId);
  if (props.list.id !== 'completed')
    return <TaskListContent {...props} view={view} />;
  return (
    <Suspense
      fallback={<LoadingState shape="list" rows={4} label="Loading tasks" />}
    >
      <CompletedTaskHistory
        store={view.store}
        accountId={view.account?.accountId ?? ''}
        workspaceId={props.workspaceId}
        recent={view.completions}
        loading={view.reading || view.failed}
        unsynced={view.unsynced}
      >
        {(history, Older) => (
          <TaskListContent
            {...props}
            view={view}
            history={history}
            Older={Older}
          />
        )}
      </CompletedTaskHistory>
    </Suspense>
  );
}
