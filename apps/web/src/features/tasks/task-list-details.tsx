import { useContext, useEffect, useRef } from 'react';
import type { Task } from '@tidynotebook/core';
import { FrameSideTarget, Inset, Notice } from '@tidynotebook/ui';
import { taskKey } from './completion-feedback.ts';
import { TaskDetails, TaskDetailsEmpty } from './details.tsx';
import type { ChangeDescription } from './step-list.ts';
import type { TaskListModel } from './use-task-list.ts';

/** Why a change failed. The sheet covers the page, which states it too. */
function SheetFailure({ message }: { message: string }) {
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    notice.current?.scrollIntoView({ block: 'nearest' });
  }, [message]);
  return (
    <Inset ref={notice} padX={4} padY={3}>
      <Notice tone="problem" message={message} />
    </Inset>
  );
}

/** Saves the changes of the steps, also in the open editor of the same task. */
function stepChanges(page: TaskListModel, task: Task): ChangeDescription {
  const key = taskKey(task);
  const tell = (message: string) =>
    page.fail(`"${task.title}": ${message}`, key);
  const draft = () => {
    const { current } = page.editor.description;
    return current?.key === key ? current : null;
  };
  return async (change, { words, told, isLast } = {}) => {
    const open = isLast ? null : draft();
    const saved =
      open?.takes(change) === false
        ? 'Save or cancel the open editor of this task first. Its steps are not the same.'
        : await page.changes.describe(task, change);
    if (typeof saved === 'string') {
      tell(
        words?.trim()
          ? `${saved} These words are not saved: "${words}"`
          : saved,
      );
      return null;
    }
    const inDraft = (isLast ? null : draft())?.apply(change);
    const message = saved.message ?? inDraft ?? told;
    if (message) tell(message);
    else page.settle(key);
    return saved;
  };
}

/** What the side panel of the list shows. */
export function TaskListDetails({ page }: { page: TaskListModel }) {
  const side = useContext(FrameSideTarget);
  const { selected, view, commands, editor, open } = page;
  if (!selected) return <TaskDetailsEmpty overlay={side.overlay} />;
  const key = taskKey(selected);
  const readOnly = commands.readOnly(selected);
  const editable =
    side.overlay &&
    selected.state === 'open' &&
    !readOnly &&
    editor.edit?.key !== key &&
    page.rows.some(
      ({ task, completion }) => !completion && taskKey(task) === key,
    );
  return (
    <>
      {side.overlay && page.failureOf(key) && (
        <SheetFailure message={page.failureOf(key)} />
      )}
      <TaskDetails
        key={key}
        task={selected}
        zone={view.zoneOf(selected)}
        createdAt={open.createdAt}
        displayZone={view.zone}
        now={page.now}
        workspaceName={page.scope.names.get(selected.workspaceId) ?? ''}
        accountId={page.accountId}
        selection={{
          context: page.completionContext,
          rows: page.rows,
          knownCompletions: open.completions ?? page.known.completions,
          detailOpener: page.selection.opener,
          addButton: page.addButton,
        }}
        checking={open.checking}
        overlay={side.overlay}
        show={page.selection.show}
        close={page.selection.close}
        members={page.directory.get(selected.workspaceId) ?? []}
        readOnly={readOnly}
        describe={stepChanges(page, selected)}
        edit={
          editable
            ? () => {
                side.closeSheet?.();
                editor.start(selected);
              }
            : undefined
        }
        write={(command) => page.update(selected, command)}
      />
    </>
  );
}
