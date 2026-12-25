import { useContext, useEffect } from 'react';
import { floatingTimeAt } from '@tidynotebook/core';
import { FrameSideTarget } from '@tidynotebook/ui';
import { taskKey } from './completion-feedback.ts';
import { TaskComposer, TaskInlineEditor } from './editor.tsx';
import type { TaskRow } from './lists.ts';
import { taskPanelFieldId } from './task-panel-field.ts';
import { firstTyped } from './typed-ahead.ts';
import type { TaskListModel } from './use-task-list.ts';

/** What each task editor of the list needs, or `null` while no store is open. */
function editorBase({ accountId, view }: TaskListModel) {
  return (
    view.store && {
      accountId,
      deviceId: view.store.deviceId,
      self: {
        accountId,
        name: view.account?.name || view.account?.email || 'Me',
        timeZone: view.zone,
      },
      zone: view.zone,
    }
  );
}

/** The line that adds tasks. */
export function TaskAddLine({ page }: { page: TaskListModel }) {
  const { add, scope, view } = page;
  const { added, send } = add;
  // The editor has the typed text now. A later mount must not add it again.
  useEffect(() => send({ type: 'placed' }), [added, send]);
  const base = editorBase(page);
  if (!base) return null;
  const typed = firstTyped(add.typed);
  return (
    <TaskComposer
      editorKey={add.added}
      addedTo={add.addedTo}
      initialWords={{
        ...add.words,
        title: add.words.title + typed.line,
        rest: typed.rest,
      }}
      workspaceId={page.workspaceId}
      workspaces={
        scope.all
          ? Array.from(scope.names, ([id, name]) => ({ id, name })).filter(
              ({ id }) => scope.roles.get(id) !== 'viewer',
            )
          : []
      }
      created={add.created}
      {...base}
      initialDate={
        add.date ||
        (page.list.id === 'today'
          ? floatingTimeAt(page.now, view.zone).date
          : '')
      }
      close={add.close}
      save={page.create}
      keep={page.commands.create}
    />
  );
}

/** The editor in the place of its row. */
export function TaskRowEditor({
  page,
  row: { task },
}: {
  page: TaskListModel;
  row: TaskRow;
}) {
  const side = useContext(FrameSideTarget);
  const { view, editor, actions, newestTasks } = page;
  const base = editorBase(page);
  const key = taskKey(task);
  if (!base || !editor.edit) return null;
  return (
    <TaskInlineEditor
      {...base}
      workspaceId={task.workspaceId}
      close={() => editor.close(key)}
      complete={(row) =>
        void actions.current.complete(
          newestTasks.current.get(key) ?? task,
          undefined,
          row,
        )
      }
      task={page.known.tasks.get(key) ?? task}
      taskZone={view.zoneOf(task)}
      drafts={editor.drafts}
      draftDescription={editor.description}
      write={async (seen, command) => {
        if (!(await page.update(seen, command))) return false;
        // The row shows the edit when the editor closes.
        await view.lastRead.current;
        return true;
      }}
      destinationOf={page.destinationOf}
      moved={(label) => page.change.show(`Moved to ${label}.`)}
      openPanel={(field, opener) =>
        side.open?.(opener, field ? taskPanelFieldId(field, task) : undefined)
      }
      moreDetails={!side.visible || side.overlay}
      focusTitle={editor.edit.focusTitle}
      selected={page.selected ? taskKey(page.selected) === key : false}
    />
  );
}
