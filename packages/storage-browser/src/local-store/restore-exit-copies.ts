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

/** Writes the updates that the document of their note lacks. */
function writeMissing(
  { db, tables }: RestoreContext,
  updates: readonly DocumentUpdateRow[],
): Promise<readonly DocumentUpdateRow[]> {
  return guard('keeping the last work of a page', () =>
    db.transaction(
      'rw',
      [tables.documents, tables.documentUpdates],
      async () => {
        const [key] = updates;
        if (key === undefined) return [];
        const document = await readDocumentRow(tables, key);
        if (document?.epoch !== key.epoch) return [];
        const missing = missingFrom(document.bytes, updates);
        await tables.documentUpdates.bulkPut(missing);
        return missing;
      },
    ),
  );
}

/**
 * Writes the work that the documents of this device lack, and removes the
 * copies. Work that a document already holds gets no row, because a row says
 * that no version holds it. Work whose document is gone or has another
 * generation goes, as `removeStrayUpdates` removes such a row. Each note is
 * apart, so a note that the database refuses keeps only its own copies.
 */
export async function restoreExitCopies(
  ctx: RestoreContext,
  copies: ExitCopies,
): Promise<void> {
  const notes = Map.groupBy(
    copies.all().map(({ key, value }) => ({
      key,
      updates: updatesOf(value, ctx.newId).filter(
        (update) => update.serverOrigin === ctx.serverOrigin,
      ),
    })),
    ({ updates: [first] }) =>
      first === undefined
        ? null
        : JSON.stringify([
            first.accountId,
            first.workspaceId,
            first.fileId,
            first.epoch,
          ]),
  );
  for (const found of notes.values()) {
    let written: readonly DocumentUpdateRow[];
    try {
      written = await writeMissing(
        ctx,
        found.flatMap(({ updates }) => updates),
      );
    } catch {
      continue;
    }
    for (const { key } of found) copies.remove(key);
    const [first] = written;
    if (first === undefined) continue;
    const { accountId, workspaceId, fileId } = first;
    ctx.publish({ accountId, workspaceId, fileId, kind: 'document' });
  }
}
