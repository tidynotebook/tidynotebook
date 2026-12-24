import { useLayoutEffect, useRef } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { taskZone } from '../../lib/task-zone.ts';
import type { MadeNoteTasks, NoteLine } from './make-note-tasks.ts';
import { deadlineZone, useTaskDirectory } from './task-directory.ts';

const failed: MadeNoteTasks = {
  message: 'The task could not be saved on this device. Try again.',
  path: null,
  undo: null,
};

/** The saves of each note in progress, for its key and its field. */
const saves = new Map<string, { lines: Set<string>; last: Promise<unknown> }>();

/**
 * Runs the saves of one note one after the other, so that each one sees the
 * tasks of the last one. Answers `null` for lines that wait or run already,
 * such as those of a second quick press.
 */
async function inTurn<T>(
  fileId: string,
  key: string,
  save: () => Promise<T>,
): Promise<T | null> {
  const note = saves.get(fileId) ?? {
    lines: new Set<string>(),
    last: Promise.resolve(),
  };
  if (note.lines.has(key)) return null;
  saves.set(fileId, note);
  note.lines.add(key);
  const turn = note.last.then(save);
  note.last = turn.catch(() => undefined);
  try {
    return await turn;
  } finally {
    note.lines.delete(key);
    if (note.lines.size === 0) saves.delete(fileId);
  }
}

/**
 * Makes tasks from lines of one note. The function keeps its identity. It
 * answers `null` for lines that it saves at this moment.
 */
export function useMakeNoteTasks(
  store: LocalStore,
  workspaceId: string,
  fileId: string,
): (
  lines: readonly NoteLine[],
) => Promise<(MadeNoteTasks & { ok: boolean }) | null> {
  const { account } = useSession();
  const role = useWorkspaceRole(workspaceId);
  const directory = useTaskDirectory();
  async function make(lines: readonly NoteLine[]) {
    if (!account || !role || role === 'viewer') return { ...failed, ok: false };
    const { accountId } = account;
    const timeZone = taskZone(account.preferences.tasks);
    return inTurn(fileId, JSON.stringify(lines), async () => {
      try {
        const { makeNoteTasks } = await import('./make-note-tasks.ts');
        const made = await makeNoteTasks(lines, {
          store,
          accountId,
          workspaceId,
          fileId,
          role,
          timeZone,
          members: directory.get(workspaceId) ?? [],
          zoneOf: (task) => deadlineZone(task, directory, accountId, timeZone),
        });
        return { ...made, ok: true };
      } catch {
        return { ...failed, ok: false };
      }
    });
  }
  const latest = useRef(make);
  useLayoutEffect(() => {
    latest.current = make;
  });
  return useRef((lines: readonly NoteLine[]) => latest.current(lines)).current;
}
