/**
 * The dates of the notes from the last list of the server.
 *
 * The feed and a snapshot carry no dates, so the row of a file only knows when
 * this device received it. One record holds all dates of a workspace: a list
 * replaces them in one write.
 */
import type { ListedDates, LocalStore } from '@tidynotebook/sync';
import { guard } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';

const recordName = 'listed-dates';

function readDates(stored: string): readonly ListedDates[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(stored);
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const dates: ListedDates[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) return null;
    const cells: unknown[] = row;
    const [fileId, headRevisionId, createdAt, updatedAt] = cells;
    if (
      typeof fileId !== 'string' ||
      (headRevisionId !== null && typeof headRevisionId !== 'string') ||
      typeof createdAt !== 'string' ||
      typeof updatedAt !== 'string'
    )
      return null;
    dates.push({ fileId, headRevisionId, createdAt, updatedAt });
  }
  return dates;
}

export function createListedDatesSlice({
  serverOrigin,
  db,
  tables,
}: LocalStoreContext): Pick<LocalStore, 'keepListedDates' | 'readListedDates'> {
  return {
    keepListedDates(
      accountId: string,
      workspaceId: string,
      dates: readonly ListedDates[],
    ): Promise<void> {
      const value = JSON.stringify(
        dates.map((date) => [
          date.fileId,
          date.headRevisionId,
          date.createdAt,
          date.updatedAt,
        ]),
      );
      return guard('keeping the dates of the notes', () =>
        db.transaction('rw', tables.preferences, tables.cursors, async () => {
          // A sign-out removes the cursor, so a write that comes after it
          // leaves nothing on the device.
          const cursor: unknown = await tables.cursors.get([
            serverOrigin,
            accountId,
            workspaceId,
          ]);
          if (cursor === undefined) return;
          await tables.preferences.put({
            serverOrigin,
            accountId,
            workspaceId,
            name: recordName,
            value,
          });
        }),
      );
    },

    readListedDates(
      accountId: string,
      workspaceId: string,
    ): Promise<readonly ListedDates[] | null> {
      return guard('reading the dates of the notes', async () => {
        const row = await tables.preferences.get([
          serverOrigin,
          accountId,
          workspaceId,
          recordName,
        ]);
        return row === undefined ? null : readDates(row.value);
      });
    },
  };
}
