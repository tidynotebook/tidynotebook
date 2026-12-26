/** Puts the copies of pages that ended into the database. */
import {
  applyDocumentUpdate,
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
function updatesOf(value: string, newId: () => string): DocumentUpdateRow[] {
  try {
    const copy: unknown = JSON.parse(value);
    if (copy === null || typeof copy !== 'object' || !('updates' in copy))
      return [];
    const { updates, ...key } = copy;
    if (!Array.isArray(updates)) return [];
    return updates.map((bytes) =>
      validateDocumentUpdate({
        ...key,
        updateId: newId(),
        bytes: bytesOfBase64(String(bytes)),
      }),
    );
  } catch {
    return [];
  }
}

/** The updates of each note and generation, which can build on each other. */
function byNote(updates: readonly DocumentUpdateRow[]): DocumentUpdateRow[][] {
  const notes = Map.groupBy(updates, (row) =>
    JSON.stringify([row.accountId, row.workspaceId, row.fileId, row.epoch]),
  );
  return [...notes.values()];
}

/** Whether `after` holds nothing that `before` lacks. */
const isSame = (before: Uint8Array, after: Uint8Array): boolean =>
  observedCovers(
    { epoch: 1, state: observeDocument(before) },
    { epoch: 1, state: observeDocument(after) },
  );

/**
 * The updates that the document lacks and can take. An update can build on a
 * later one, because the settings keep no order, so each update that joins
 * gives the refused ones another try.
 */
function missingFrom(
  document: Uint8Array,
  updates: readonly DocumentUpdateRow[],
): readonly DocumentUpdateRow[] {
  const missing: DocumentUpdateRow[] = [];
  let current = document;
  let waiting = updates;
  for (;;) {
    const refused: DocumentUpdateRow[] = [];
    for (const update of waiting) {
      const written = applyDocumentUpdate(current, update.bytes);
      if (!written.ok) refused.push(update);
      else if (!isSame(current, written.value.document)) {
        missing.push(update);
        current = written.value.document;
      }
    }
    if (refused.length === 0 || refused.length === waiting.length)
      return missing;
    waiting = refused;
  }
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
    found
      .flatMap(({ value }) => updatesOf(value, newId))
      .filter((work) => work.serverOrigin === serverOrigin),
  );
  const written = await guard('keeping the last work of a page', () =>
    db.transaction(
      'rw',
      [tables.documents, tables.documentUpdates],
      async () => {
        const rows: DocumentUpdateRow[] = [];
        for (const work of works) {
          const [key] = work;
          if (key === undefined) continue;
          const document = await readDocumentRow(tables, key);
          if (document?.epoch === key.epoch)
            rows.push(...missingFrom(document.bytes, work));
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
