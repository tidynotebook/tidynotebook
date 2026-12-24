import { useContext, useLayoutEffect, useRef } from 'react';
import type { Task } from '@tidynotebook/core';
import { FrameSideTarget } from '@tidynotebook/ui';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { taskKey } from './completion-feedback.ts';
import { rowFocusTarget } from './row-focus.ts';
import type { TaskCommands } from './task-commands.ts';
import type { RowActions } from './task-list-row.tsx';
import { taskPanelFieldId } from './task-panel-field.ts';
import type { TaskChangeActions } from './use-task-changes.ts';
import type { useTaskSelection } from './use-task-selection.ts';

/**
 * What a person can do from a row. The ref stays the same, so a row does not
 * draw again when only the actions change.
 */
export function useRowActions({
  commands,
  selection,
  selected,
  complete,
  startEdit,
  focused,
  changes,
  fail,
}: {
  commands: TaskCommands;
  selection: ReturnType<typeof useTaskSelection>;
  selected: Task | undefined;
  complete: RowActions['complete'];
  startEdit: RowActions['edit'];
  focused: RowActions['focused'];
  changes: TaskChangeActions;
  fail: (message?: string) => void;
}) {
  const side = useContext(FrameSideTarget);

  async function copy(task: Task, opener: Element | null) {
    try {
      const { copyTaskInput } = await import('./input.ts');
      const body = copyTaskInput(task, commands.ids());
      await commands.create(task.workspaceId, body);
      if (opener instanceof HTMLElement) selection.opener.current = opener;
      await selection.showCreated(task.workspaceId, body.id);
    } catch {
      fail('The copy could not be saved on this device.');
    }
  }

  const rowActions: RowActions = {
    focusTarget: rowFocusTarget,
    complete,
    select(task, row) {
      selection.select(task, row);
      // A docked panel shows the selected task. A sheet is closed until a
      // press opens it.
      if (side.overlay) side.open?.(row);
    },
    edit(task, focusTitle) {
      const row = taskRowElement(task);
      if (row) selection.select(task, row);
      startEdit(task, focusTitle);
    },
    panel(task, field, opener) {
      selection.select(task, opener);
      side.open?.(opener, taskPanelFieldId(field));
    },
    focused,
    copy,
    reschedule: changes.askDate,
    prioritize: changes.prioritize,
    trash: (task, opener) =>
      changes.trash(task, opener, () => {
        if (selected && taskKey(selected) === taskKey(task)) selection.close();
      }),
  };
  const actions = useRef(rowActions);
  useLayoutEffect(() => {
    actions.current = rowActions;
  });
  return actions;
}
