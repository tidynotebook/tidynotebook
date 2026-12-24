import { lazy, Suspense } from 'react';
import { Button, Notice } from '@tidynotebook/ui';
import { ChangeToast } from './change-toast.tsx';
import type { TaskListModel } from './use-task-list.ts';

const TaskRefusalNotice = lazy(() => import('./task-refusal-notice.tsx'));

/** What the person must know about the list, above its rows. */
export function TaskListNotices({ page }: { page: TaskListModel }) {
  const { workspaceId, scope, change, open, failure, linkMessage } = page;
  return (
    <>
      {change.notice && (
        <ChangeToast notice={change.notice} dismiss={change.dismiss} />
      )}
      {open.refused && (
        <Notice
          message={
            open.refused.retryable
              ? 'Connect to check access to this task.'
              : 'This task is unavailable.'
          }
        >
          {open.refused.retryable && (
            <Button variant="secondary" onClick={open.retry}>
              Try again
            </Button>
          )}
        </Notice>
      )}
      {failure && <Notice tone="problem" message={failure} />}
      {page.sort.failed && (
        <Notice
          tone="problem"
          message="The sort order could not be saved. Try again."
        />
      )}
      {linkMessage && <Notice message={linkMessage} />}
      {scope.refusals.length > 0 && (
        <Suspense fallback={null}>
          {scope.refusals.map(({ workspaceId: target, count }) => (
            <TaskRefusalNotice
              key={target}
              workspaceId={target}
              count={count}
              workspaceName={
                target === workspaceId ? undefined : scope.names.get(target)
              }
            />
          ))}
        </Suspense>
      )}
    </>
  );
}
