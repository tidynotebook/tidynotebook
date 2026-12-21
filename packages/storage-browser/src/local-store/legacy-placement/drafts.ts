import { readDocumentText } from '@tidynotebook/note-document';
import { partitionRange } from '../../database.ts';
import { validateLegacyDraft } from '../../legacy-records.ts';
import { validateDraft } from '../../migrations.ts';
import {
  foldTextIntoDocument,
  readDocumentRow,
  writeDocumentRow,
} from '../documents.ts';
import type { LocalStoreContext } from '../shared.ts';
import { keep, unplacedWorkCode, type PlacementState } from './kept-work.ts';
import { baseTextOf, heldByServer, joinedText } from './texts.ts';

/**
 * Places the marked drafts of one partition.
 *
 * A draft takes the text that joins it with the document, and the document
 * takes that text as unsent work of this device, so the two agree when the
 * editor opens. A draft that cannot be joined goes to the recovery area.
 * The answer counts the drafts that wait.
 */
export async function placeDrafts(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  state: PlacementState,
): Promise<number> {
  const { serverOrigin, tables } = ctx;
  let waiting = 0;
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const marks: unknown[] = await tables.legacyDrafts
    .where('[serverOrigin+accountId+workspaceId+workingCopyId]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  for (const value of marks) {
    const mark = validateLegacyDraft(value);
    const key: [string, string, string, string] = [
      serverOrigin,
      accountId,
      workspaceId,
      mark.workingCopyId,
    ];
    const stored: unknown = await tables.drafts.get(key);
    const draft = stored === undefined ? null : validateDraft(stored);
    if (draft !== null && state.blocked.has(draft.fileId)) {
      waiting += 1;
      continue;
    }
    if (draft === null || draft.deleted) {
      await tables.legacyDrafts.delete(key);
      continue;
    }
    const documentKey = {
      serverOrigin,
      accountId,
      workspaceId,
      fileId: draft.fileId,
    };
    const row = await readDocumentRow(tables, documentKey);
    const held =
      (await heldByServer(ctx, accountId, workspaceId, draft.fileId)) ||
      draft.baseRevisionId !== null;
    if (row === null && held && !state.snapshotRead) {
      waiting += 1;
      continue;
    }
    // A note that no server holds starts its document with its first save.
    if (row === null && !held) {
      await tables.legacyDrafts.delete(key);
      continue;
    }
    const accepted = row === null ? null : readDocumentText(row.bytes);
    const joined =
      accepted === null
        ? null
        : state.unplaced.has(draft.fileId)
          ? joinedText(null, draft.text, accepted)
          : joinedText(
              await baseTextOf(
                ctx,
                accountId,
                workspaceId,
                draft.lastCheckpointId ?? draft.baseRevisionId,
              ),
              draft.text,
              accepted,
            );
    if (joined === null) {
      await keep(ctx, state.kept, state.changes, accountId, workspaceId, {
        fileId: draft.fileId,
        path: draft.path,
        text: draft.text,
        code: unplacedWorkCode,
        mutationId: null,
        revisionId: null,
        follows: draft.lastCheckpointId ?? draft.baseRevisionId,
      });
      await tables.drafts.delete(key);
      state.changes.push({
        accountId,
        workspaceId,
        fileId: draft.fileId,
        kind: 'conflict',
      });
    } else {
      if (joined !== accepted) {
        const folded = await foldTextIntoDocument(
          tables,
          documentKey,
          joined,
          held,
        );
        await writeDocumentRow(tables, folded.row);
      }
      if (joined !== draft.text)
        await tables.drafts.put({ ...draft, text: joined });
    }
    await tables.legacyDrafts.delete(key);
    state.changes.push({
      accountId,
      workspaceId,
      fileId: draft.fileId,
      kind: 'file',
    });
  }
  return waiting;
}
