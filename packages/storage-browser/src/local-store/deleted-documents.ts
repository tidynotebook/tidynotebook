/**
 * The documents of notes that this device does not list any more.
 *
 * A permanent deletion removes the rows of a note, and not its document. A full
 * snapshot that leaves a note out does the same for a note in Trash, and its
 * restore needs the document. Only the server can tell the two apart.
 */
import { Dexie } from 'dexie';
import { contentDigest } from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import type { LocalStore } from '@tidynotebook/sync';
import { guard, partitionRange } from '../database.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validateSnapshotItem,
} from '../migrations.ts';
import { readStoredDocumentRow, type DocumentKey } from './documents.ts';
import type { LocalStoreContext } from './shared.ts';

type Tables = LocalStoreContext['tables'];

const inNote = '[serverOrigin+accountId+workspaceId+fileId]';

/** Removes the stored text of `digest` when no other row names it. */
async function removeUnusedText(
  tables: Tables,
  { serverOrigin, accountId, workspaceId }: DocumentKey,
  digest: string,
): Promise<void> {
  const place = [serverOrigin, accountId, workspaceId] as const;
  const { lower, upper } = partitionRange(...place);
  const used = new Set<string | null>();
  const files: unknown[] = await tables.acceptedFiles
    .where(inNote)
    .between(lower, upper, true, true)
    .toArray();
  for (const row of files)
    used.add(validateAcceptedFile(row).acceptedHeadDigest);
  const versions: unknown[] = await tables.checkpoints
    .where(inNote)
    .between(lower, upper, true, true)
    .toArray();
  for (const row of versions) used.add(validateCheckpoint(row).digest);
  const staged: unknown[] = await tables.snapshotItems
    .where('[serverOrigin+accountId+workspaceId+token]')
    .between(lower, upper, true, true)
    .toArray();
  for (const row of staged) used.add(validateSnapshotItem(row).digest);
  if (!used.has(digest)) await tables.contents.delete([...place, digest]);
}

export type DeletedDocuments = Pick<
  LocalStore,
  'unlistedDocuments' | 'removeDeletedDocument'
>;

export function createDeletedDocuments({
  serverOrigin,
  db,
  tables,
}: LocalStoreContext): DeletedDocuments {
  return {
    unlistedDocuments: (accountId, workspaceId) =>
      guard('finding the documents of notes that are not listed', () =>
        db.transaction(
          'r',
          [tables.documents, tables.acceptedFiles],
          async () => {
            const { lower, upper } = partitionRange(
              serverOrigin,
              accountId,
              workspaceId,
            );
            // The keys alone, because the documents hold all text of the
            // workspace.
            const fileIds = async (
              table: Tables['documents'] | Tables['acceptedFiles'],
            ): Promise<string[]> => {
              const keys: unknown[] = await table
                .where(inNote)
                .between(lower, upper, true, true)
                .primaryKeys();
              return keys.map((key) => String(Array.isArray(key) && key[3]));
            };
            const listed = new Set(await fileIds(tables.acceptedFiles));
            return (await fileIds(tables.documents)).filter(
              (fileId) => !listed.has(fileId),
            );
          },
        ),
      ),

    removeDeletedDocument: (accountId, workspaceId, fileId) =>
      guard('removing the document of a deleted note', () =>
        db.transaction(
          'rw',
          [
            tables.documents,
            tables.documentUpdates,
            tables.contents,
            tables.acceptedFiles,
            tables.checkpoints,
            tables.snapshotItems,
          ],
          async () => {
            const key = { serverOrigin, accountId, workspaceId, fileId };
            const place = [
              serverOrigin,
              accountId,
              workspaceId,
              fileId,
            ] as const;
            if ((await tables.acceptedFiles.get([...place])) !== undefined)
              return;
            const row = await readStoredDocumentRow(tables, key);
            const digest =
              row === null
                ? null
                : await Dexie.waitFor(
                    contentDigest(readDocumentText(row.bytes)),
                  );
            await tables.documents.delete([...place]);
            await tables.documentUpdates
              .where(inNote)
              .equals([...place])
              .delete();
            if (digest !== null) await removeUnusedText(tables, key, digest);
          },
        ),
      ),
  };
}
