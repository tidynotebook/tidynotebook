import type { WaitingWords } from '@tidynotebook/sync';
import { guard } from '../database.ts';
import { validateAcceptedFile } from '../migrations.ts';
import { notesWithUnversionedWork, readDocumentRow } from './documents.ts';
import type { LocalStoreContext } from './shared.ts';

/** The live notes whose document holds words that no version holds. */
export function waitingWords(
  { serverOrigin, db, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<readonly WaitingWords[]> {
  const read = async (): Promise<WaitingWords[]> => {
    const found: WaitingWords[] = [];
    for (const fileId of await notesWithUnversionedWork(
      tables,
      serverOrigin,
      accountId,
      workspaceId,
    )) {
      const stored: unknown = await tables.acceptedFiles.get([
        serverOrigin,
        accountId,
        workspaceId,
        fileId,
      ]);
      if (stored === undefined) continue;
      const file = validateAcceptedFile(stored);
      if (file.deleted) continue;
      // Another device moved the note to Trash, and a version would bring it
      // back for everyone.
      const isTrashedElsewhere =
        file.acceptedHeadRevisionId !== null && file.acceptedPath === null;
      const row = await readDocumentRow(tables, {
        serverOrigin,
        accountId,
        workspaceId,
        fileId,
      });
      found.push({
        fileId,
        sendsAtStart: !isTrashedElsewhere && row?.discarded !== true,
      });
    }
    return found;
  };
  return guard('finding the words with no version', () =>
    db.transaction(
      'r',
      [tables.documents, tables.documentUpdates, tables.acceptedFiles],
      read,
    ),
  );
}
