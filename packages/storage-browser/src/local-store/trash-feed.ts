import type { RemoteChange } from '@tidynotebook/sync';
import { guard, type DocumentRow, type FileRow } from '../database.ts';
import { showRestored } from './restored-name.ts';
import type { LocalStoreContext } from './shared.ts';

export type TrashFeed = {
  /**
   * Follows one note of the feed after its row is written. `current` is the row
   * before, and `isDirty` tells that work of this device waited on it.
   */
  readonly follow: (
    file: {
      readonly fileId: string;
      readonly deleted: boolean;
      readonly path: string;
    },
    current: FileRow | null,
    isDirty: boolean,
    document: DocumentRow | null,
  ) => Promise<void>;
  /** Tells the screens about the notes, after the transaction. */
  readonly announce: () => void;
};

/** The code that keeps unsent words. Few pages have a deletion that meets some. */
export const loadTrashWords = () =>
  guard('loading the code of Trash', () => import('./trash-words.ts'));

/** The notes that one page of the feed moves to Trash or brings back. */
export async function createTrashFeed(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  changes: readonly RemoteChange[],
): Promise<TrashFeed> {
  const { serverOrigin, publish } = ctx;
  // An import cannot run inside the transaction.
  const words = changes.some((change) => change.file?.deleted)
    ? await loadTrashWords()
    : null;
  const trashed: string[] = [];
  const restored: string[] = [];
  return {
    async follow({ fileId, deleted, path }, current, isDirty, document) {
      if (!deleted) {
        // This device can keep words of a note that it does not list.
        const hasWords =
          document?.unversioned === true && document.discarded !== true;
        if (current?.deleted ?? hasWords) restored.push(fileId);
        if (current?.deleted === true && isDirty)
          await showRestored(ctx, accountId, workspaceId, fileId);
        return;
      }
      const key = { serverOrigin, accountId, workspaceId, fileId };
      if (
        isDirty &&
        (await words?.keepWordsInTrash(ctx, key, { servedPath: path }))
      )
        trashed.push(fileId);
    },
    announce() {
      for (const fileId of trashed)
        for (const change of words?.trashChanges(
          accountId,
          workspaceId,
          fileId,
        ) ?? [])
          publish(change);
      for (const fileId of restored)
        publish({
          accountId,
          workspaceId,
          fileId,
          kind: 'file',
          restored: true,
        });
    },
  };
}
