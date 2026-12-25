import { useContext, useEffect, useRef } from 'react';
import { FrameSideTarget, Inset, Notice } from '@tidynotebook/ui';
import { taskKey } from './completion-feedback.ts';
import { TaskDetails, TaskDetailsEmpty } from './details.tsx';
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
      {side.overlay && page.failure && <SheetFailure message={page.failure} />}
      <TaskDetails
        list={page.list.id}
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
          knownCompletions: page.known.completions,
          detailOpener: page.selection.opener,
          addButton: page.addButton,
        }}
        checking={open.checking}
        overlay={side.overlay}
        close={page.selection.close}
        members={page.directory.get(selected.workspaceId) ?? []}
        readOnly={readOnly}
        describe={async (change, missing) => {
          const draft = () => {
            const { current } = editor.description;
            return current?.key === key ? current : null;
          };
          if (draft()?.takes(change) === false) {
            page.fail(
              'Save or cancel the open editor of this to-do first. Its steps are not the same.',
            );
            return null;
          }
          const saved = await page.changes.describe(selected, change, missing);
          if (saved) {
            page.fail('');
            draft()?.apply(change);
          }
          return saved;
        }}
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
