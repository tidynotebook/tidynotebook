/** The permanent deletion of notes, on the server and on this device. */
import { generateUUID } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { isShown } from '../app/shown-account.ts';
import { problemStatus } from './problem-text.ts';

/** The largest file set the purge operation accepts in one request. */
const purgeBatchSize = 1000;

type Purge = (body: {
  readonly mutationId: string;
  readonly fileIds: string[];
}) => Promise<{
  readonly data?: { readonly purgedFileIds: readonly string[] } | undefined;
  readonly error?: unknown;
}>;

type Place = {
  readonly store: Pick<
    LocalStore,
    'forgetPurgedFiles' | 'setDeletedHere'
  > | null;
  /** Whether this device can hold notes while `store` is `null`. */
  readonly holdsNotes: () => Promise<boolean>;
  readonly accountId: string;
  readonly workspaceId: string;
};

export type DeletedForGood = {
  readonly deletedIds: ReadonlySet<string>;
  /** Why the server stopped, or `null`. */
  readonly refusal: { readonly error: unknown } | null;
  /**
   * What this device could not do, or `null`. After `read` the rest of the
   * notes stay, because one of them can be live here. After `forget` this device
   * still shows notes that are deleted.
   */
  readonly localProblem: 'read' | 'forget' | null;
};

/** What the person reads when this device had a problem, or `null`. */
export function localProblemMessage({
  localProblem,
  deletedIds,
}: Pick<DeletedForGood, 'localProblem' | 'deletedIds'>): string | null {
  if (localProblem === null) return null;
  if (localProblem === 'forget')
    return `The server deleted the ${deletedIds.size === 1 ? 'note' : 'notes'}. Reload this page to update this device.`;
  return `${deletedIds.size === 0 ? 'No note was deleted' : 'Some notes were not deleted'}, because this device could not check its own notes. Reload this page and try again.`;
}

/**
 * Deletes notes for good. This device notes the choice before each request, so
 * it does not keep unsent words that the person deletes here. After no clear
 * answer the choice stays, because the server can have deleted the notes. A
 * note that is live on this device stays on the server too, so nothing is
 * deleted when this device cannot tell which notes are live.
 */
export async function deleteForGood(
  { store, holdsNotes, accountId, workspaceId }: Place,
  fileIds: readonly string[],
  purge: Purge,
): Promise<DeletedForGood> {
  const deletedIds = new Set<string>();
  let refusal: DeletedForGood['refusal'] = null;
  let localProblem: DeletedForGood['localProblem'] = null;
  /** The notes that this device lets go, or `null` when it cannot tell. */
  const choose = async (
    ids: readonly string[],
  ): Promise<readonly string[] | null> => {
    if (store === null) return (await holdsNotes()) ? null : ids;
    return store
      .setDeletedHere(accountId, workspaceId, ids, true)
      .catch(() => null);
  };
  const endChoice = async (ids: readonly string[]): Promise<void> => {
    if (store === null || ids.length === 0) return;
    await store
      .setDeletedHere(accountId, workspaceId, ids, false)
      .catch(() => {});
  };
  for (
    let index = 0;
    index < fileIds.length && refusal === null;
    index += purgeBatchSize
  ) {
    const batch = await choose(fileIds.slice(index, index + purgeBatchSize));
    if (batch === null) {
      localProblem = 'read';
      break;
    }
    if (batch.length === 0) continue;
    if (!isShown(accountId)) {
      await endChoice(batch);
      break;
    }
    const { data, error } = await purge({
      mutationId: generateUUID(),
      fileIds: [...batch],
    });
    if (error !== undefined || data === undefined) {
      refusal = { error };
      const status = problemStatus(error);
      if (status !== null && status < 500) await endChoice(batch);
      break;
    }
    for (const fileId of data.purgedFileIds) deletedIds.add(fileId);
    await endChoice(batch.filter((fileId) => !deletedIds.has(fileId)));
  }
  if (store !== null && deletedIds.size > 0)
    await store
      .forgetPurgedFiles(accountId, workspaceId, [...deletedIds])
      .catch(() => {
        localProblem ??= 'forget';
      });
  return { deletedIds, refusal, localProblem };
}
