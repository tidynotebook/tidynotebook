import { lazy, Suspense, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { LoadingState, Page } from '@tidynotebook/ui';
import { LoadingSide } from '../../shell/loading-side.tsx';
import {
  createCompletionFeedback,
  type CompletionFeedback,
} from './completion-feedback.ts';
import { TaskCompletionToast } from './completion-toast.tsx';
import { taskLists } from './lists.ts';
import { TaskListContent } from './task-list-content.tsx';
import { useChangeNotice, type ChangeNotices } from './use-change-notice.ts';
import { useTasks } from './use-tasks.ts';

// A change message is rare, so the toast loads with the first one and stays
// off the first screen of Tasks.
const ChangeToast = lazy(async () => ({
  default: (await import('./change-toast.tsx')).ChangeToast,
}));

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
  // The messages stay when the person opens another list, with their undo. The
  // page shows one toast at a time.
  const change = useChangeNotice(() => {
    if (feedback.notice) feedback.dismiss(feedback.notice);
  });
  return (
    <>
      <TaskListPage
        key={workspaceId + list.id}
        workspaceId={workspaceId}
        list={list}
        feedback={feedback}
        change={change}
      />
      {change.notice && (
        <Suspense fallback={null}>
          <ChangeToast notice={change.notice} dismiss={change.dismiss} />
        </Suspense>
      )}
      <TaskCompletionToast feedback={feedback} />
    </>
  );
}

function TaskListPage(props: {
  workspaceId: string;
  list: (typeof taskLists)[number];
  feedback: CompletionFeedback;
  change: ChangeNotices;
}) {
  const view = useTasks(props.workspaceId);
  if (props.list.id !== 'completed')
    return <TaskListContent {...props} view={view} />;
  return (
    <Suspense
      fallback={
        <>
          <Page>
            <LoadingState shape="list" rows={4} label="Loading tasks" />
          </Page>
          <LoadingSide label="Loading task details" />
        </>
      }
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
