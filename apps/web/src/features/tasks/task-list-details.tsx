import { useContext } from 'react';
import { FrameSideTarget } from '@tidynotebook/ui';
import { taskKey } from './completion-feedback.ts';
import { TaskDetails, TaskDetailsEmpty } from './details.tsx';
import type { TaskListModel } from './use-task-list.ts';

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
      describe={(change) => page.changes.describe(selected, change)}
      edit={
        editable
          ? () => {
              side.closeSheet?.();
              editor.start(selected);
            }
          : undefined
      }
      write={(command, revision) => page.update(selected, command, revision)}
    />
  );
}
