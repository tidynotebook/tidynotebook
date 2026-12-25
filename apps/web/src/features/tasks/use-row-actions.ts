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
import type { TaskDrag } from './use-task-drag.ts';
import type { TaskPicks } from './use-task-picks.ts';
import type { useTaskSelection } from './use-task-selection.ts';

/**
 * What a person can do from a row. The ref stays the same, so a row does not
 * draw again when only the actions change.
 */
export function useRowActions({
  commands,
  picks,
  drag,
  selection,
  selected,
  complete,
  startEdit,
  focused,
  changes,
  fail,
}: {
  commands: TaskCommands;
  picks: TaskPicks;
  drag: TaskDrag;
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
    pick(task, how, row) {
      const key = taskKey(task);
      const target =
        how === 'next' || how === 'previous'
          ? rowFocusTarget(row, how === 'next' ? 1 : -1)
          : row;
      if (how === 'clear') {
        if (!picks.count) return false;
        picks.clear();
      } else if (how === 'all') {
        if (!picks.some) return false;
        picks.all();
      } else if (!picks.can(task)) return false;
      else if (how === 'toggle') picks.toggle(task);
      else if (how === 'add') picks.toggle(task, selected && taskKey(selected));
      else if (how === 'range') {
        const from = document.activeElement?.closest<HTMLElement>(
          'main [data-task-row]',
        );
        picks.range(
          key,
          from?.dataset.taskRow ?? (selected && taskKey(selected)),
        );
      } else if (target?.dataset.taskRow)
        picks.range(target.dataset.taskRow, key);
      if (how !== 'clear') target?.focus();
      return true;
    },
    complete(task, completion, trigger) {
      const tasks = picks.targets(task);
      if (tasks.length < 2 || !trigger?.hasAttribute('data-task-row'))
        return complete(task, completion, trigger);
      return changes.complete(tasks, picks.drop).then(() => true);
    },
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
      side.open?.(opener, taskPanelFieldId(field, task));
    },
    focused,
    copy,
    drag: (task, transfer) => drag.begin(picks.targets(task), transfer),
    reschedule: (task, opener) => changes.askDate(picks.targets(task), opener),
    prioritize: (task, priority) =>
      changes.prioritize(picks.targets(task), priority),
    trash: (task, opener) =>
      changes.trash(picks.targets(task), opener, (moved) => {
        if (selected && moved.some((one) => taskKey(one) === taskKey(selected)))
          selection.close();
      }),
  };
  const actions = useRef(rowActions);
  useLayoutEffect(() => {
    actions.current = rowActions;
  });
  return actions;
}
