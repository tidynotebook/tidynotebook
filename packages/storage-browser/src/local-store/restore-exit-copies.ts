/** Puts the copies of pages that ended into the database. */
import {
  applyDocumentUpdate,
  mergeDocumentUpdates,
  observedCovers,
  observeDocument,
} from '@tidynotebook/note-document';
import { bytesOfBase64 } from '@tidynotebook/sync';
import { guard, type DocumentUpdateRow } from '../database.ts';
import { validateDocumentUpdate } from '../migrations.ts';
import { readDocumentRow } from './documents.ts';
import type { ExitCopies } from './exit-copies.ts';
import type { LocalStoreContext } from './shared.ts';

type RestoreContext = Pick<
  LocalStoreContext,
  'serverOrigin' | 'db' | 'tables' | 'newId' | 'publish'
>;

/** The updates of one copy, or none when it is damaged. */
function updatesOf(value: string, updateId: string): DocumentUpdateRow[] {
  try {
    const copy: unknown = JSON.parse(value);
    if (copy === null || typeof copy !== 'object' || !('updates' in copy))
      return [];
    const { updates, ...key } = copy;
    if (!Array.isArray(updates)) return [];
    return updates.map((bytes) =>
      validateDocumentUpdate({
        ...key,
        updateId,
        bytes: bytesOfBase64(String(bytes)),
      }),
    );
  } catch {
    return [];
  }
}

/** The updates of each note and generation as one. */
function byNote(updates: readonly DocumentUpdateRow[]): DocumentUpdateRow[] {
  const notes = Map.groupBy(updates, (row) =>
    JSON.stringify([row.accountId, row.workspaceId, row.fileId, row.epoch]),
  );
  return [...notes.values()].flatMap((rows) => {
    const [first] = rows;
    if (first === undefined) return [];
    try {
      const bytes = mergeDocumentUpdates(rows.map((row) => row.bytes));
      return [{ ...first, bytes }];
    } catch {
      return rows;
    }
  });
}

/** Whether the document lacks a part of the work and can take it. */
function lacksWork(document: Uint8Array, work: Uint8Array): boolean {
  const joined = applyDocumentUpdate(document, work);
  if (!joined.ok) return false;
  return !observedCovers(
    { epoch: 1, state: observeDocument(document) },
    { epoch: 1, state: observeDocument(joined.value.document) },
  );
}

/**
 * Writes the work that the documents of this device lack, and removes the
 * copies. Work that a document already holds gets no row, because a row says
 * that no version holds it. Work whose document is gone or has another
 * generation goes, as `removeStrayUpdates` removes such a row.
 */
export async function restoreExitCopies(
  { serverOrigin, db, tables, newId, publish }: RestoreContext,
  copies: ExitCopies,
): Promise<void> {
  const found = copies.all();
  if (found.length === 0) return;
  const works = byNote(
    found.flatMap(({ value }) => updatesOf(value, newId())),
  ).filter((work) => work.serverOrigin === serverOrigin);
  const written = await guard('keeping the last work of a page', () =>
    db.transaction(
      'rw',
      [tables.documents, tables.documentUpdates],
      async () => {
        const rows: DocumentUpdateRow[] = [];
        for (const work of works) {
          const document = await readDocumentRow(tables, work);
          if (
            document?.epoch === work.epoch &&
            lacksWork(document.bytes, work.bytes)
          )
            rows.push(work);
        }
        await tables.documentUpdates.bulkPut(rows);
        return rows;
      },
    ),
  );
  for (const { key } of found) copies.remove(key);
  for (const { accountId, workspaceId, fileId } of written)
    publish({ accountId, workspaceId, fileId, kind: 'document' });
}
