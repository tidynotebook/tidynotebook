import { useLayoutEffect, useRef } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import type { MadeNoteTasks, NoteLine } from './make-note-tasks.ts';
import { deadlineZone, useTaskDirectory } from './task-directory.ts';

const failed: MadeNoteTasks = {
  message: 'The task could not be saved on this device. Try again.',
  path: null,
  undo: null,
};

/** The notes with a save in progress, for the key and the field of a note. */
const saving = new Set<string>();

/**
 * Makes tasks from lines of one note. The function keeps its identity. It
 * answers `null` and does nothing while the last lines of the note are saved.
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
    const timeZone = account.preferences.tasks?.timeZone ?? 'UTC';
    if (saving.has(fileId)) return null;
    saving.add(fileId);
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
    } finally {
      saving.delete(fileId);
    }
  }
  const latest = useRef(make);
  useLayoutEffect(() => {
    latest.current = make;
  });
  return useRef((lines: readonly NoteLine[]) => latest.current(lines)).current;
}
