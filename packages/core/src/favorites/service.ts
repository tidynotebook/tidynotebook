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
import type { WorkspaceStore, WorkspaceTransaction } from '../files/ports.ts';
import {
  applyFavoriteChanges,
  favoriteKey,
  maxFavorites,
  type Favorite,
  type FavoriteChange,
} from './model.ts';

/** How many batches the server knows again. Each device waits for one. */
const keptBatches = 50;

/**
 * Whose favourites a device means. A browser has one session for all its tabs,
 * and a tab can still show another account than the session has. Then the actor
 * is not this account, and the request is `forbidden`.
 */
export type FavoritesOwner = {
  readonly workspaceId: string;
  readonly accountId: string;
};

async function permitOwner(
  tx: WorkspaceTransaction,
  actor: Actor,
  { workspaceId, accountId }: FavoritesOwner,
): Promise<Result<unknown>> {
  return accountId === actor.accountId
    ? permitRead(tx, actor, workspaceId)
    : fail('forbidden');
}

/** The favourites without the notes that were deleted for good. */
async function withoutPurged(
  tx: WorkspaceTransaction,
  items: readonly Favorite[],
): Promise<readonly Favorite[]> {
  const notes = items.flatMap((item) =>
    item.kind === 'note' ? [item.fileId] : [],
  );
  const purged = new Set(notes.length === 0 ? [] : await tx.purgedFiles(notes));
  return items.filter(
    (item) => item.kind !== 'note' || !purged.has(item.fileId),
  );
}

/**
 * The favourites with room for some new ones. A folder can exist on one device
 * alone while it holds no note, so such a folder goes out only when its place
 * is necessary, and never when a change of the same batch names it.
 */
async function withRoom(
  tx: WorkspaceTransaction,
  items: readonly Favorite[],
  places: number,
  named: ReadonlySet<string> = new Set(),
): Promise<readonly Favorite[]> {
  if (items.length + places <= maxFavorites) return items;
  const folders = items.flatMap((item) =>
    item.kind === 'folder' && !named.has(favoriteKey(item)) ? [item.path] : [],
  );
  const empty = new Set(
    folders.length === 0 ? [] : await tx.foldersWithoutNote(folders),
  );
  return items.filter(
    (item) => item.kind !== 'folder' || !empty.has(item.path),
  );
}

/** Every item that a change names. */
function itemsOf(change: FavoriteChange): readonly Favorite[] {
  if (change.type === 'replace') return [change.item, change.with];
  return change.type === 'move' && change.before !== null
    ? [change.item, change.before]
    : [change.item];
}

/** How many items the changes add that are not in the list. */
function newItems(
  items: readonly Favorite[],
  changes: readonly FavoriteChange[],
): number {
  const held = new Set(items.map(favoriteKey));
  const added = changes.flatMap((change) =>
    change.type === 'add' ? [favoriteKey(change.item)] : [],
  );
  return new Set(added.filter((key) => !held.has(key))).size;
}

export function readFavorites(
  store: WorkspaceStore,
  actor: Actor,
  owner: FavoritesOwner,
): Promise<Result<readonly Favorite[]>> {
  return store.transact<Result<readonly Favorite[]>>(
    actor,
    owner.workspaceId,
    async (tx) => {
      const permitted = await permitOwner(tx, actor, owner);
      if (!permitted.ok) return permitted;
      const { items } = await tx.favorites();
      return ok(await withRoom(tx, await withoutPurged(tx, items), 1));
    },
    { readOnly: true },
  );
}

/** Whether the database can keep the text, and a person can see all of it. */
function isPlainLine(text: string): boolean {
  return (
    text !== '' &&
    text === text.trim() &&
    text.isWellFormed() &&
    !/\p{Cc}/u.test(text)
  );
}

function namesSearch(item: Favorite): boolean {
  return (
    item.kind !== 'search' ||
    (isPlainLine(item.query) && isPlainLine(item.name))
  );
}

function namesFolder(item: Favorite): boolean {
  return (
    item.kind !== 'folder' ||
    (item.path !== '' && isStoredFolderPath(item.path))
  );
}

/**
 * Applies one batch of changes of a device and gives the list after them. A
 * batch that the server already applied changes nothing.
 *
 * A folder that is not in its stored spelling is `invalid_path`, and a search
 * that is no plain line of text is `invalid_content`. Then no change of the
 * request applies.
 */
export function changeFavorites(
  store: WorkspaceStore,
  actor: Actor,
  owner: FavoritesOwner,
  batch: {
    readonly batchId: string;
    readonly changes: readonly FavoriteChange[];
  },
): Promise<Result<readonly Favorite[]>> {
  return store.transact<Result<readonly Favorite[]>>(
    actor,
    owner.workspaceId,
    async (tx) => {
      const permitted = await permitOwner(tx, actor, owner);
      if (!permitted.ok) return permitted;
      const { batchId, changes } = batch;
      const added = changes.flatMap((change) =>
        change.type === 'add'
          ? [change.item]
          : change.type === 'replace'
            ? [change.with]
            : [],
      );
      if (!added.every(namesFolder)) return fail('invalid_path');
      if (!added.every(namesSearch)) return fail('invalid_content');
      const held = await tx.favorites();
      const kept = await withoutPurged(tx, held.items);
      const items = await withRoom(
        tx,
        kept,
        newItems(kept, changes),
        new Set(changes.flatMap(itemsOf).map(favoriteKey)),
      );
      if (held.batches.includes(batchId)) return ok(items);
      const next = applyFavoriteChanges(items, changes);
      await tx.saveFavorites({
        items: next,
        batches: [...held.batches, batchId].slice(-keptBatches),
      });
      return ok(next);
    },
  );
}
