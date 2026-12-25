/** The new path of a note that the server never took. */
import type { LocalChange } from '@tidynotebook/sync';
import { guard, type FileRow } from '../database.ts';
import { validateAcceptedFile, validateCheckpoint } from '../migrations.ts';
import { queueRowsOf } from './parked.ts';
import { draftsOfFile, type LocalStoreContext } from './shared.ts';

/** Moves every waiting save of one unsent note to `toPath`, in place. */
export async function renameUnsentNote(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
  toPath: string,
): Promise<boolean> {
  const { serverOrigin, db, tables, publish } = ctx;
  const partition = [serverOrigin, accountId, workspaceId] as const;
  const isRenamed = await guard('naming a new note', () =>
    db.transaction(
      'rw',
      [tables.queue, tables.checkpoints, tables.acceptedFiles, tables.drafts],
      async () => {
        const stored: unknown = await tables.acceptedFiles.get([
          ...partition,
          fileId,
        ]);
        if (stored === undefined) return false;
        const file: FileRow = validateAcceptedFile(stored);
        if (file.acceptedHeadRevisionId !== null) return false;
        const rows = (await queueRowsOf(ctx, accountId, workspaceId)).filter(
          ({ state, input }) =>
            state !== 'conflict' &&
            input.revisions.some((revision) => revision.fileId === fileId),
        );
        if (rows.length === 0) return false;
        const earlier = new Set<string>();
        for (const row of rows) {
          const revisions = [];
          for (const revision of row.input.revisions) {
            if (revision.fileId !== fileId) {
              revisions.push(revision);
              continue;
            }
            earlier.add(revision.path);
            revisions.push({ ...revision, path: toPath });
            const version: unknown = await tables.checkpoints.get([
              ...partition,
              revision.id,
            ]);
            if (version !== undefined)
              await tables.checkpoints.put({
                ...validateCheckpoint(version),
                path: toPath,
              });
          }
          await tables.queue.put({
            ...row,
            state: 'pending',
            digest: null,
            input: { ...row.input, revisions },
          });
        }
        if (earlier.has(file.path))
          await tables.acceptedFiles.put({ ...file, path: toPath });
        for (const draft of await draftsOfFile(
          ctx,
          accountId,
          workspaceId,
          fileId,
        ))
          if (earlier.has(draft.path))
            await tables.drafts.put({ ...draft, path: toPath });
        return true;
      },
    ),
  );
  if (isRenamed)
    for (const kind of ['file', 'draft', 'queue'] as const)
      publish({ accountId, workspaceId, fileId, kind } satisfies LocalChange);
  return isRenamed;
}
