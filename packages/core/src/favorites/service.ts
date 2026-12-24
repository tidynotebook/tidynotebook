/**
 * The use cases of the favourites of a member.
 *
 * The favourites belong to the account of the actor in one workspace. No use
 * case takes an account, and the row policy of the table binds the row to the
 * actor again, so a member never reads the favourites of another. Both use
 * cases need the `read` action only: a favourite changes no note, so a person
 * who can only read has favourites too.
 */
import type { Actor } from '../identity/actor.ts';
import { fail, ok, type Result } from '../files/model.ts';
import { isStoredFolderPath } from '../files/path.ts';
import { permitRead } from '../files/permit.ts';
import type { WorkspaceStore } from '../files/ports.ts';
import {
  applyFavoriteChanges,
  type Favorite,
  type FavoriteChange,
} from './model.ts';

export function readFavorites(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
): Promise<Result<readonly Favorite[]>> {
  return store.transact<Result<readonly Favorite[]>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitRead(tx, actor, workspaceId);
      return permitted.ok ? ok(await tx.favorites()) : permitted;
    },
    { readOnly: true },
  );
}

function namesFolder(item: Favorite): boolean {
  return (
    item.kind !== 'folder' ||
    (item.path !== '' && isStoredFolderPath(item.path))
  );
}

/**
 * Applies the changes of one device and gives the list after them.
 *
 * A folder that is not in its stored spelling is `invalid_path`, and then no
 * change of the request applies.
 */
export function changeFavorites(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  changes: readonly FavoriteChange[],
): Promise<Result<readonly Favorite[]>> {
  return store.transact<Result<readonly Favorite[]>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitRead(tx, actor, workspaceId);
      if (!permitted.ok) return permitted;
      const added = changes.flatMap((change) =>
        change.type === 'add'
          ? [change.item]
          : change.type === 'replace'
            ? [change.with]
            : [],
      );
      if (!added.every(namesFolder)) return fail('invalid_path');
      const held = await tx.favorites();
      const next = applyFavoriteChanges(held, changes);
      if (next !== held) await tx.saveFavorites(next);
      return ok(next);
    },
  );
}
