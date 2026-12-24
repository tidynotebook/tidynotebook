import type { Task } from '@tidynotebook/core';
import {
  CalendarIcon,
  CheckCircleIcon,
  CloseIcon,
  FlagIcon,
  IconButton,
  Inline,
  Menu,
  PriorityMark,
} from '@tidynotebook/ui';
import { noteTrashRow } from '../../lib/note-menu.ts';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { actionIcon } from '../../shell/action-icons.tsx';
import { pickedDateId } from './task-panel-field.ts';
import type { TaskListModel } from './use-task-list.ts';

const priorities: readonly Task['priority'][] = [1, 2, 3, 4];

/** What a person can do with the picked tasks, in the header of the list. */
export function TaskPickActions({ page }: { page: TaskListModel }) {
  const { picks, actions } = page;
  function act(change: (first: Task, opener: Element) => unknown) {
    const [first] = picks.tasks();
    const opener = document.activeElement;
    if (first && opener) void change(first, opener);
  }
  function clear() {
    const [first] = picks.tasks();
    picks.clear();
    if (first) taskRowElement(first)?.focus();
  }
  return (
    <Inline
      role="group"
      aria-label="Selected tasks"
      gap={{ fine: 1, coarse: 0 }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        clear();
      }}
    >
      <IconButton
        glyph={<CheckCircleIcon />}
        label="Complete the selected tasks"
        tooltip="Complete"
        onClick={() => void page.changes.complete(picks.tasks(), picks.drop)}
      />
      <IconButton
        id={pickedDateId}
        glyph={<CalendarIcon />}
        label="Reschedule the selected tasks"
        tooltip="Reschedule"
        ariaHasPopup="dialog"
        onClick={() =>
          act((task, opener) => actions.current.reschedule(task, opener))
        }
      />
      <Menu
        label="Set the priority of the selected tasks"
        icon={<FlagIcon />}
        trigger="toolbar"
        triggerClassName="size-control"
        tooltip="Priority"
        sheetTitle="Priority"
        items={priorities.map((priority) => ({
          id: String(priority),
          label: 'P' + priority,
          icon: <PriorityMark priority={priority} />,
          onSelect: () =>
            act((task) => actions.current.prioritize(task, priority)),
        }))}
      />
      <IconButton
        glyph={actionIcon(noteTrashRow.icon)}
        label="Move the selected tasks to Trash"
        tooltip={noteTrashRow.label}
        onClick={() =>
          act((task, opener) => actions.current.trash(task, opener))
        }
      />
      <IconButton
        glyph={<CloseIcon />}
        label="Clear the selection"
        tooltip="Clear the selection"
        onClick={clear}
      />
    </Inline>
  );
}
