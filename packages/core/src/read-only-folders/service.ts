/**
 * The use cases of the folders that apps can only read.
 *
 * The marks belong to the workspace, so they stop the apps of every member.
 * Every member reads them. A member who can write notes sets and removes them,
 * and only in the application: an app that could remove a mark would make the
 * mark useless.
 */
import { actsAsApp, authorize, type Actor } from '../identity/actor.ts';
import { fail, ok, type Result } from '../files/model.ts';
import { isStoredFolderPath } from '../files/path.ts';
import { permitRead } from '../files/permit.ts';
import type { WorkspaceStore, WorkspaceTransaction } from '../files/ports.ts';
import {
  dropMark,
  maxReadOnlyFolders,
  readOnlyFor,
  type ReadOnlyFolder,
} from '../files/read-only.ts';

export function listReadOnlyFolders(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
): Promise<Result<readonly ReadOnlyFolder[]>> {
  return store.transact<Result<readonly ReadOnlyFolder[]>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitRead(tx, actor, workspaceId);
      return permitted.ok ? ok(await tx.readOnlyFolders()) : permitted;
    },
    { readOnly: true },
  );
}

function changeMarks(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  change: (tx: WorkspaceTransaction) => Promise<Result<void>>,
): Promise<Result<readonly ReadOnlyFolder[]>> {
  return store.transact<Result<readonly ReadOnlyFolder[]>>(
    actor,
    workspaceId,
    async (tx) => {
      const role = await tx.role();
      if (role === null || actsAsApp(actor)) return fail('forbidden');
      const permitted = authorize(actor, workspaceId, role, 'write');
      if (!permitted.ok) return permitted;
      const changed = await change(tx);
      return changed.ok ? ok(await tx.readOnlyFolders()) : changed;
    },
  );
}

/**
 * Marks a folder, or changes nothing when it has a mark.
 *
 * No note tells the server that an empty folder has a new name, so the
 * application sends its former path as `movedFrom`, and the mark goes along.
 */
export function addReadOnlyFolder(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  path: string,
  movedFrom: string | null = null,
): Promise<Result<readonly ReadOnlyFolder[]>> {
  return changeMarks(store, actor, workspaceId, async (tx) => {
    if (!isStoredFolderPath(path)) return fail('invalid_path');
    if (movedFrom !== null && movedFrom !== path) {
      const marks = await tx.readOnlyFolders();
      if (!marks.some((mark) => mark.path === movedFrom)) return ok(undefined);
      const files = (await tx.filesBelow([movedFrom])).get(movedFrom);
      if (files?.all === 0) await dropMark(tx, movedFrom);
    }
    const marks = await tx.readOnlyFolders();
    if (marks.some((mark) => mark.path === path)) return ok(undefined);
    const set = marks.filter((mark) => mark.movedFrom === null);
    if (set.length >= maxReadOnlyFolders) return fail('read_only_folder_limit');
    await tx.addReadOnlyFolder({ path, movedFrom: null });
    return ok(undefined);
  });
}

/** Removes the mark of a folder, or changes nothing when it has none. */
export function removeReadOnlyFolder(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  path: string,
): Promise<Result<readonly ReadOnlyFolder[]>> {
  return changeMarks(store, actor, workspaceId, async (tx) => {
    await dropMark(tx, path);
    return ok(undefined);
  });
}

/**
 * Refuses new files that this actor cannot save, before work that saves them in
 * more than one transaction, such as an import.
 */
export function permitNewPaths(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  paths: readonly string[],
): Promise<Result<void>> {
  if (!actsAsApp(actor)) return Promise.resolve(ok(undefined));
  return store.transact<Result<void>>(
    actor,
    workspaceId,
    async (tx) => {
      const refused = readOnlyFor(actor, await tx.readOnlyFolders(), [
        { fileId: '', paths },
      ]);
      return refused.length > 0 ? fail('read_only_folder') : ok(undefined);
    },
    { readOnly: true },
  );
}
