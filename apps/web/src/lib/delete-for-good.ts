/** The permanent deletion of notes, on the server and on this device. */
import { generateUUID } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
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
  readonly accountId: string;
  readonly workspaceId: string;
};

export type DeletedForGood = {
  readonly deletedIds: ReadonlySet<string>;
  /** Why the server stopped, or `null`. */
  readonly refusal: { readonly error: unknown } | null;
  /** Whether this device could not forget the deleted notes. */
  readonly localFailure: boolean;
};

/**
 * Deletes notes for good. This device notes the choice before each request, so
 * it does not keep unsent words that the person deletes here. After no clear
 * answer the choice stays, because the server can have deleted the notes. A
 * note that is live on this device stays on the server too.
 */
export async function deleteForGood(
  { store, accountId, workspaceId }: Place,
  fileIds: readonly string[],
  purge: Purge,
): Promise<DeletedForGood> {
  const deletedIds = new Set<string>();
  let refusal: DeletedForGood['refusal'] = null;
  const note = (
    ids: readonly string[],
    isDeleted: boolean,
  ): Promise<readonly string[]> =>
    store === null || ids.length === 0
      ? Promise.resolve(ids)
      : store
          .setDeletedHere(accountId, workspaceId, ids, isDeleted)
          // The deletion goes on. At worst, unsent words stay in Needs
          // attention.
          .catch(() => ids);
  for (
    let index = 0;
    index < fileIds.length && refusal === null;
    index += purgeBatchSize
  ) {
    const batch = [
      ...(await note(fileIds.slice(index, index + purgeBatchSize), true)),
    ];
    if (batch.length === 0) continue;
    const { data, error } = await purge({
      mutationId: generateUUID(),
      fileIds: batch,
    });
    if (error !== undefined || data === undefined) {
      refusal = { error };
      const status = problemStatus(error);
      if (status !== null && status < 500) await note(batch, false);
      break;
    }
    for (const fileId of data.purgedFileIds) deletedIds.add(fileId);
    await note(
      batch.filter((fileId) => !deletedIds.has(fileId)),
      false,
    );
  }
  if (deletedIds.size === 0)
    return { deletedIds, refusal, localFailure: false };
  try {
    if (store === null) throw new Error('The local store is not available.');
    await store.forgetPurgedFiles(accountId, workspaceId, [...deletedIds]);
    return { deletedIds, refusal, localFailure: false };
  } catch {
    return { deletedIds, refusal, localFailure: true };
  }
}
