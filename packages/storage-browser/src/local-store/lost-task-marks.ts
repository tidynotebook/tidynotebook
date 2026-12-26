/** Which workspaces of an account can have lost to-dos. */
import { accountRange, type Tables } from '../database.ts';
import { lostTaskRows } from './lost-task-rows.ts';
import type { LocalStoreContext } from './shared.ts';
import type { TaskPartition } from './task-mirror.ts';

const markName = 'lost-tasks';

/**
 * Notes that a workspace can have lost to-dos. No index has them, and a read of
 * each to-do of the account after each change would take too long.
 */
export const markLostTasks = (
  tables: Pick<Tables, 'preferences'>,
  { serverOrigin, accountId, workspaceId }: TaskPartition,
) =>
  tables.preferences.put({
    serverOrigin,
    accountId,
    workspaceId,
    name: markName,
    value: '',
  });

/**
 * The workspaces with lost to-dos that this device can give back. A mark with
 * no such to-do goes away. The to-dos of a person who can only read stay with
 * the workspace until its engine runs for another reason.
 */
export async function workspacesWithLostTasks(
  { serverOrigin, db, tables }: LocalStoreContext,
  accountId: string,
): Promise<readonly string[]> {
  const { lower, upper } = accountRange(serverOrigin, accountId);
  const marks = (
    await tables.preferences
      .where('[serverOrigin+accountId+workspaceId+name]')
      .between(lower, upper, true, true)
      .primaryKeys()
  ).filter(([, , , name]) => name === markName);
  if (marks.length === 0) return [];
  return db.transaction('rw', tables.preferences, tables.tasks, async () => {
    const found: string[] = [];
    for (const mark of marks) {
      const [, , workspaceId] = mark;
      const rows = await lostTaskRows(
        tables,
        serverOrigin,
        accountId,
        workspaceId,
      );
      if (rows.some(({ lost }) => lost.hidden === undefined))
        found.push(workspaceId);
      else await tables.preferences.delete(mark);
    }
    return found;
  });
}
