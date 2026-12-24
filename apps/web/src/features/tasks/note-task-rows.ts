import type { Task } from '@tidynotebook/core';
import { sourceNote } from './note-source.ts';

/** What the side panel of a note lists. */
export function noteTaskRows(
  tasks: readonly Task[],
  {
    fileId,
    day,
    today,
    kept,
  }: {
    readonly fileId: string;
    /** The date of a daily note. */
    readonly day: string | null;
    readonly today: string;
    /** Tasks that the person completed here, which stay in their place. */
    readonly kept: ReadonlySet<string>;
  },
) {
  const listed = tasks
    .filter((task) => !task.trashedAt)
    .sort(
      (a, b) =>
        (a.createdAt ?? '').localeCompare(b.createdAt ?? '') ||
        a.position.localeCompare(b.position),
    );
  const shown = (task: Task) => task.state === 'open' || kept.has(task.id);
  const fromNote = listed.filter((task) => sourceNote(task)?.fileId === fileId);
  const ofDay =
    day === null
      ? []
      : listed
          .filter(
            (task) =>
              shown(task) &&
              !fromNote.includes(task) &&
              task.due &&
              (task.due.date === day ||
                // The note of today also shows what is late.
                (day === today && task.due.date < today)),
          )
          .sort((a, b) => dueKey(a).localeCompare(dueKey(b)));
  return {
    open: fromNote.filter(shown),
    completed: fromNote.filter((task) => !shown(task)),
    ofDay,
  };
}

function dueKey(task: Task): string {
  return `${task.due?.date ?? ''} ${task.due?.time ?? '99'}`;
}
