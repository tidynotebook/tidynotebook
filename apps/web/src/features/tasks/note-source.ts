/**
 * The note that a task comes from. The task keeps the address of the note as
 * its source link, so an older version of the app keeps it as well.
 */
import type { Task } from '@tidynotebook/core';
import { sourceAddress } from './source-link.ts';

export type SourceNote = {
  readonly fileId: string;
  /** The path of the note in the app, with the heading of the line. */
  readonly path: string;
};

const notePath = /^\/w\/([^/]+)\/notes\/([^/]+)\/?$/;

/**
 * The host is not compared: one server can have more than one address, and the
 * note opens in this app in each case.
 */
export function sourceNote(
  task: Pick<Task, 'source' | 'workspaceId'>,
): SourceNote | null {
  const address = sourceAddress(task.source?.url);
  const [, workspaceId, fileId] =
    (address && notePath.exec(address.pathname)) ?? [];
  if (!address || !fileId || workspaceId !== task.workspaceId) return null;
  return {
    fileId,
    path: `/w/${workspaceId}/notes/${fileId}${address.hash}`,
  };
}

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
