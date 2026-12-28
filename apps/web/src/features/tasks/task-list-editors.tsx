import { useContext, useRef } from 'react';
import { generateUUID } from '@tidynotebook/core';
import { FrameSideTarget } from '@tidynotebook/ui';
import { taskKey } from './completion-feedback.ts';
import { TaskComposer, TaskInlineEditor } from './editor.tsx';
import { FailedTasks } from './failed-tasks.tsx';
import type { TaskRow } from './lists.ts';
import { editorBase, rowWorkspace } from './editor-base.ts';
import { saveTask, type LivePage } from './new-tasks.ts';
import type { KeptRowDraft } from './row-draft.ts';
import { mayTakeFocus } from './task-focus.ts';
import { holdTask, settleTask } from './unsaved-tasks.ts';
import { dayOfList } from './use-early-lines.ts';
import { taskPanelFieldId } from './task-panel-field.ts';
import type { TaskListModel } from './use-task-list.ts';

/** The line that adds tasks. */
export function TaskAddLine({
  page,
  live,
  draft,
  close,
}: {
  page: TaskListModel;
  live: LivePage;
  draft: KeptRowDraft;
  close: (restoreFocus: boolean) => void;
}) {
  const { add, scope } = page;
  const base = editorBase(page);
  if (!base) return null;
  return (
    <TaskComposer
      editorKey={add.added}
      addedTo={add.addedTo}
      draft={draft}
      caret={add.caret ?? undefined}
      focus={mayTakeFocus()}
      failed={
        <FailedTasks
          tasks={add.failed}
          retry={() => add.send({ type: 'retry' })}
        />
      }
      workspaces={
        scope.all
          ? Array.from(scope.names, ([id, name]) => ({ id, name })).filter(
              ({ id }) => scope.roles.get(id) !== 'viewer',
            )
          : []
      }
      {...base}
      initialDate={(instant) => dayOfList(page, instant)}
      close={close}
      save={(target, body, words, instant) => {
        saveTask(
          page,
          live,
          target,
          body,
          {
            ...words,
            accountId: page.accountId,
            workspaceId: page.workspaceId,
            ended: { instant, day: dayOfList(page, instant), saved: add.saved },
          },
          add.saved,
        );
        draft.end();
        add.send({ type: 'added', target });
      }}
      keep={page.commands.create}
    />
  );
}

/** The editor in the place of its row. */
export function TaskRowEditor({
  page,
  row: { task },
  overdueGroup,
}: {
  page: TaskListModel;
  row: TaskRow;
  overdueGroup: boolean;
}) {
  const side = useContext(FrameSideTarget);
  const { view, editor, actions, newestTasks } = page;
  const saved = useRef('');
  const base = editorBase(page);
  const key = taskKey(task);
  if (!base || !editor.edit?.draft) return null;
  const { draft, done } = editor.edit;
  return (
    <TaskInlineEditor
      {...base}
      close={() => editor.close(key)}
      complete={(row) =>
        void actions.current.complete(
          newestTasks.current.get(key) ?? task,
          undefined,
          row,
        )
      }
      addButton={() => page.addButton.current}
      task={page.known.tasks.get(key) ?? task}
      taskZone={view.zoneOf(task)}
      draft={draft}
      write={async (seen, command) => {
        const mutationId = generateUUID();
        const { line, description } = draft.read();
        const words = {
          accountId: page.accountId,
          workspaceId: page.workspaceId,
          line,
          description,
          id: seen.id,
          isEdit: true,
          start: seen,
          ...(command.kind === 'edit' && { fields: command.fields }),
        };
        holdTask(words);
        if (done) settleTask(done);
        try {
          if (!(await page.update(seen, command, { mutationId }))) return false;
        } finally {
          settleTask(words);
        }
        saved.current = mutationId;
        // The row shows the edit when the editor closes.
        await view.lastRead.current;
        return true;
      }}
      destinationOf={page.destinationOf}
      moved={(seen, fields, label) =>
        void page.changes.moved(
          { task: seen, fields, mutationId: saved.current },
          label,
        )
      }
      openPanel={(field, opener) =>
        side.open?.(opener, field ? taskPanelFieldId(field, task) : undefined)
      }
      moreDetails={!side.visible || side.overlay}
      workspace={rowWorkspace(page, task)}
      overdueGroup={overdueGroup}
      focus={!editor.edit.caret || mayTakeFocus('[aria-label="Edit task"]')}
      focusTitle={editor.edit.focusTitle}
      caret={editor.edit.caret}
      isDone={!!done}
      selected={page.selected ? taskKey(page.selected) === key : false}
    />
  );
}
