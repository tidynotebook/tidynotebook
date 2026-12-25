import type { LostTaskState, TaskRow, Tables } from '../database.ts';

/** The to-dos of one workspace that wait until the server took them back. */
export async function lostTaskRows(
  tables: Pick<Tables, 'tasks'>,
  serverOrigin: string,
  accountId: string,
  workspaceId: string,
): Promise<readonly (TaskRow & { readonly lost: LostTaskState })[]> {
  const rows = await tables.tasks
    .where('[serverOrigin+accountId+workspaceId]')
    .equals([serverOrigin, accountId, workspaceId])
    .filter(({ lost }) => lost !== undefined)
    .toArray();
  return rows.flatMap(({ lost, ...row }) => (lost ? [{ ...row, lost }] : []));
}
