/**
 * The changes that a person makes from a row, from a set of selected rows or
 * from a heading of the list, with their message, their undo and the place of
 * the focus after them. The page loads this module with the first change.
 */
import type { Task } from '@tidynotebook/core';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { taskDescriptionLimit } from '../../lib/task-limits.ts';
import type { StepChange } from '../../lib/task-steps.ts';
import { taskKey } from './completion-feedback.ts';
import { deadlineLabel } from './date-labels.ts';
import { counted } from './lists.ts';
import { focusOrHeading } from './row-focus.ts';
import { dueOn } from './schedule.ts';
import {
  createUndo,
  focusKeeper,
  named,
  openOccurrencesNow,
  openTasksNow,
  shown,
  tasksNow,
  type InTurn,
  type TaskChangePorts,
} from './task-change-steps.ts';
import {
  dueToday,
  editsToToday,
  saveEdits,
  undoEdits,
  type SavedEdit,
  type TaskEdit,
} from './task-edits.ts';
import { createTaskRemovals } from './task-removals.ts';
import type { ChangeUndo } from './use-change-notice.ts';

function createTaskEditChanges(ports: TaskChangePorts, inTurn: InTurn) {
  const { commands, zoneOf, show, fail } = ports;

  const undoOf = createUndo(ports, inTurn);

  const undoOfEdits = (
    saved: readonly SavedEdit[],
    label: (what: string) => ChangeUndo['label'],
  ) => {
    const tasks = saved.map((edit) => edit.task);
    const taken = new Set<string>();
    return undoOf(tasks, label, async () => {
      const { undone, failed } = await undoEdits(
        commands,
        saved,
        await tasksNow(ports, tasks),
        taken,
      );
      if (!failed && undone < saved.length)
        show(
          saved.length === 1
            ? 'The task changed again, so it keeps its new values.'
            : `Undid ${undone} of ${saved.length} changes. The other tasks changed again.`,
        );
      return !failed;
    });
  };

  async function edit(
    edits: readonly TaskEdit[],
    one: string,
    many: (count: string) => string,
  ) {
    const [first] = edits;
    if (!first) return;
    const keepFocus = focusKeeper(
      ports,
      taskRowElement(first.task),
      edits.map(({ task }) => task),
      ports.leaves({ ...first.task, ...first.fields }),
    );
    const { saved, failed } = await saveEdits(commands, edits);
    if (failed) fail();
    if (!saved.length) return;
    show(
      named(
        saved.map(({ task }) => task),
        one,
        many,
      ),
      undoOfEdits(saved, (what) => `Undo the change of ${what}`),
    );
    await keepFocus();
  }

  return {
    /** States that an edit moved the task to another list. */
    moved: (saved: SavedEdit, list: string) =>
      show(
        named([saved.task], `Moved to ${list}`, String),
        // The server adds a reminder to the first time of a task. This device
        // does not know it, and a task with it cannot lose the time.
        saved.fields.due?.time && !saved.task.due?.time
          ? undefined
          : undoOfEdits(
              [saved],
              (what) => `Undo the move of ${what} to ${list}`,
            ),
      ),
    async reschedule(pressed: readonly Task[], date: string | null) {
      const edits = (await openOccurrencesNow(ports, pressed)).flatMap(
        (task) => {
          const due = dueOn(task, date);
          return due?.date === task.due?.date
            ? []
            : [{ task, fields: { due } }];
        },
      );
      const [first] = edits;
      if (!first) return;
      const day =
        date && deadlineLabel({ date }, Date.now(), zoneOf(first.task));
      await edit(
        edits,
        day ? `Moved to ${day}` : 'Removed the date',
        (count) =>
          day ? `Moved ${count} to ${day}` : `Removed the date of ${count}`,
      );
    },
    /** Two quick changes each get the description that the last one wrote. */
    async describe(task: Task, change: (description: string) => StepChange) {
      const now = (await tasksNow(ports, [task])).get(taskKey(task)) ?? task;
      const changed = change(now.description);
      const { description } = changed;
      if (description === now.description) return changed;
      if (description.length > taskDescriptionLimit)
        return 'The description can have 10,000 characters at most. Remove some of its text.';
      await commands.update(now, { kind: 'edit', fields: { description } });
      await ports.lastRead.current;
      return changed;
    },
    async prioritize(pressed: readonly Task[], priority: Task['priority']) {
      await edit(
        (await openTasksNow(ports, pressed)).flatMap((task) =>
          priority === task.priority ? [] : [{ task, fields: { priority } }],
        ),
        `Set to priority ${priority}`,
        (count) => `Set ${count} to priority ${priority}`,
      );
    },
    async moveToToday(tasks: readonly Task[]) {
      const instant = Date.now();
      const { saved, failed } = await saveEdits(
        commands,
        editsToToday(
          commands,
          await openTasksNow(ports, tasks),
          instant,
          zoneOf,
        ),
      );
      if (failed) fail();
      if (!saved.length) {
        if (!failed) show('These tasks are due today. Their time passed.');
        return;
      }
      const late = saved.length - dueToday(saved, instant, zoneOf);
      show(
        `Moved ${counted(saved.length)} to Today.` +
          (late
            ? ` ${late === 1 ? '1 is' : `${late} are`} still overdue, because the time passed.`
            : ''),
        {
          ...undoOfEdits(saved, () => 'Undo the move to Today'),
          task: undefined,
        },
      );
      await shown(ports);
      if (document.activeElement === document.body)
        focusOrHeading(null, document.querySelector('main h1'));
    },
  };
}

export const createTaskChanges = (ports: TaskChangePorts, inTurn: InTurn) => ({
  ...createTaskEditChanges(ports, inTurn),
  ...createTaskRemovals(ports, inTurn),
});
