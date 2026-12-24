/** What the queue does with a new note whose name another note already has. */
import type { LocalStore, QueueEntry } from './local-port.ts';
import { isLocalStorageError } from './local-port.ts';
import { takeBatchable } from './queue-order.ts';

/**
 * The first free path of the form `Plan 2.md`. `taken` holds every path that
 * the server holds or may hold. Two paths that differ only in case are one
 * name.
 */
export function numberedPath(path: string, taken: readonly string[]): string {
  const held = new Set(taken.map((candidate) => candidate.toLowerCase()));
  const suffix = path.endsWith('.md') ? '.md' : '';
  const stem = path.slice(0, path.length - suffix.length);
  for (let number = 2; ; number += 1) {
    const candidate = `${stem} ${String(number)}${suffix}`;
    if (!held.has(candidate.toLowerCase())) return candidate;
  }
}

/** The note that an entry creates, or `null` for every other entry. */
export function createdNote(
  entry: QueueEntry,
): { readonly fileId: string; readonly path: string } | null {
  const [revision, ...others] = entry.input.revisions;
  if (
    revision === undefined ||
    others.length > 0 ||
    revision.deleted ||
    revision.content.kind !== 'markdown' ||
    (entry.input.expectedHeads[revision.fileId] ?? null) !== null
  )
    return null;
  return { fileId: revision.fileId, path: revision.path };
}

/**
 * Gives a new note a free name, and answers its saves in one request.
 *
 * A device chooses the name of a new note from the notes that it knows, so a
 * device that did not sync yet, or two devices with no connection, can choose
 * the same name. The person did nothing wrong and must do nothing. The first
 * save keeps the name that it stated, and the rename follows it, so the server
 * must get both together: it checks only the last name of a request. The
 * caller read the accepted state again first. The answer is `null` when the
 * note cannot be renamed here.
 */
export async function savesWithFreeName(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  entry: QueueEntry,
): Promise<readonly QueueEntry[] | null> {
  const note = createdNote(entry);
  if (note === null) return null;
  const { fileId, path } = note;
  const savesOfNote = async (): Promise<readonly QueueEntry[]> =>
    (await local.pending(accountId, workspaceId)).filter(({ input }) =>
      input.revisions.some((revision) => revision.fileId === fileId),
    );
  const saves = await savesOfNote();
  const last = saves.at(-1)?.input.revisions.at(-1);
  if (last?.path === path && !last.deleted) {
    const held = await local.listHeldPaths(accountId, workspaceId);
    const toPath = numberedPath(
      path,
      held.map((entry) => entry.path),
    );
    try {
      await local.moveFiles(accountId, workspaceId, [{ fileId, toPath }]);
    } catch (failure: unknown) {
      if (isLocalStorageError(failure) && failure.kind === 'stale') return null;
      throw failure;
    }
  }
  await local.reparentQueueEntry(accountId, entry.input.mutationId, {});
  return takeBatchable(await savesOfNote());
}
