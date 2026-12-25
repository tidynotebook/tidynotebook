import { useContext } from 'react';
import { FrameSideTarget } from '@tidynotebook/ui';
import { taskKey } from './completion-feedback.ts';
import { TaskComposer, TaskInlineEditor } from './editor.tsx';
import { FailedTasks } from './failed-tasks.tsx';
import type { TaskRow } from './lists.ts';
import { dayOfList, editorBase, saveTask, type LivePage } from './new-tasks.ts';
import { mayTakeFocus } from './task-focus.ts';
import { taskPanelFieldId } from './task-panel-field.ts';
import type { TaskListModel } from './use-task-list.ts';

/** The line that adds tasks. */
export function TaskAddLine({
  page,
  live,
}: {
  page: TaskListModel;
  live: LivePage;
}) {
  const { add, scope, view } = page;
  const base = editorBase(page);
  if (!base) return null;
  return (
    <TaskComposer
      editorKey={add.added}
      addedTo={add.addedTo}
      initialWords={{
        title: add.early?.text ?? '',
        description: add.early?.description ?? '',
      }}
      caret={add.early ?? undefined}
      focus={mayTakeFocus()}
      failed={
        <FailedTasks
          tasks={add.failed}
          retry={() => add.send({ type: 'retry' })}
        />
      }
      workspaceId={page.workspaceId}
      workspaces={
        scope.all
          ? Array.from(scope.names, ([id, name]) => ({ id, name })).filter(
              ({ id }) => scope.roles.get(id) !== 'viewer',
            )
          : []
      }
      {...base}
      initialDate={dayOfList(page, page.now)}
      close={add.close}
      save={(target, body, words) => {
        saveTask(page, live, target, body, words, add.saved);
        add.send({ type: 'added' });
      }}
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
      caret={editor.edit.early}
      isDone={editor.edit.isDone}
      selected={page.selected ? taskKey(page.selected) === key : false}
    />
  );
}
