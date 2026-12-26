/** Puts the copies of pages that ended into the database. */
import {
  applyDocumentUpdate,
  observedCovers,
  observeDocument,
} from '@tidynotebook/note-document';
import {
  bytesOfBase64,
  isLocalStorageError,
  type UnconfirmedName,
} from '@tidynotebook/sync';
import { guard, isAbort, type DocumentUpdateRow } from '../database.ts';
import { validateDocumentUpdate } from '../migrations.ts';
import { object, partition, text, textList } from '../record-fields.ts';
import { readDocumentRow } from './documents.ts';
import type { ExitCopies } from './exit-copies.ts';
import { createFileActionsSlice } from './file-actions.ts';
import type { LocalStoreContext } from './shared.ts';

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
  { db, tables }: LocalStoreContext,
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
async function restoreWork(
  ctx: LocalStoreContext,
  copies: ExitCopies,
  held: ReturnType<ExitCopies['all']>,
): Promise<void> {
  const notes = Map.groupBy(
    held.map(({ key, value }) => ({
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

/** The new name in one copy, or `null` when the copy holds none. */
function nameOf(value: string, serverOrigin: string): UnconfirmedName | null {
  try {
    const where = 'name copy';
    const copy = object(JSON.parse(value), where);
    const { serverOrigin: origin, ...place } = partition(copy, where);
    if (origin !== serverOrigin) return null;
    return {
      ...place,
      fileId: text(copy, 'fileId', where),
      path: text(copy, 'path', where),
      from: textList(copy, 'from', where),
    };
  } catch {
    return null;
  }
}

/**
 * Whether a later try can write the name. A copy that stays holds back the end
 * of the access to its workspace, so another failure must not keep it.
 */
const canSucceedLater = (failure: unknown): boolean =>
  isLocalStorageError(failure) &&
  (failure.kind === 'quota' ||
    failure.kind === 'unavailable' ||
    isAbort(failure.cause));

/** Gives the notes of this device the last work and names of earlier pages. */
export async function restoreExitCopies(
  ctx: LocalStoreContext,
  copies: ExitCopies,
): Promise<void> {
  const held = copies.all().map(({ key, value }) => ({
    key,
    value,
    name: nameOf(value, ctx.serverOrigin),
  }));
  await restoreWork(
    ctx,
    copies,
    held.filter(({ name }) => name === null),
  );
  const { moveFiles } = createFileActionsSlice(ctx);
  for (const { key, name } of held) {
    if (name === null) continue;
    const { accountId, workspaceId, fileId, path, from } = name;
    const move = () =>
      moveFiles(accountId, workspaceId, [{ fileId, toPath: path, from }]);
    try {
      // A version of the server can arrive between the read and the write.
      await move().catch((failure: unknown) => {
        if (!isLocalStorageError(failure) || failure.kind !== 'stale')
          throw failure;
        return move();
      });
    } catch (failure: unknown) {
      if (canSucceedLater(failure)) continue;
    }
    copies.remove(key);
  }
}
