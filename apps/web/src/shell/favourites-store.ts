/**
 * The favourites of one member in one workspace on this device.
 *
 * A change shows at once and waits in the kept copy until the server has it.
 * One request runs at a time. A request sends the oldest changes as one batch
 * and gets the list after them, and with no change to send it only reads the
 * list. The server applies a batch one time, so a batch whose answer was lost is
 * sent again.
 */
import {
  applyFavoriteChanges,
  generateUUID,
  type Favorite,
  type FavoriteChange,
} from '@tidynotebook/core';
import { noFavourites, type HeldFavourites } from '../lib/favourites.ts';
import type { SettingsAnswer } from '../lib/member-settings.ts';

/** The most changes that one request carries. */
const changesPerRequest = 100;

/** The wait before a refused request with changes goes again by itself. */
const retryMs = 30_000;

export type FavouritesDevice = {
  /** The kept copy, which another tab can also write. */
  readonly load: () => HeldFavourites | null;
  /** Keeps a copy, and tells whether the browser stored it. */
  readonly keep: (held: HeldFavourites) => boolean;
  readonly read: () => Promise<SettingsAnswer<readonly Favorite[]>>;
  readonly send: (
    batchId: string,
    changes: readonly FavoriteChange[],
  ) => Promise<SettingsAnswer<readonly Favorite[]>>;
  /** Runs one request at a time over all tabs, where the browser can. */
  readonly alone: (work: () => Promise<void>) => Promise<void>;
};

export type FavouritesStore = ReturnType<typeof createFavouritesStore>;

/** Whether the server will also refuse the same changes the next time. */
function refusedForGood(status: number): boolean {
  return status === 400 || status === 413 || status === 422;
}

export function createFavouritesStore(device: FavouritesDevice) {
  let held = device.load() ?? noFavourites;
  let list = applyFavoriteChanges(held.items, held.pending);
  let stored = true;
  let running = false;
  let again = false;
  let closed = true;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  function show(next: HeldFavourites): void {
    held = next;
    list = applyFavoriteChanges(next.items, next.pending);
    for (const listener of listeners) listener();
  }
  /** The copy that every tab shares, or the one of this tab without storage. */
  function latest(): HeldFavourites {
    return (stored ? device.load() : null) ?? held;
  }
  function keep(next: HeldFavourites): void {
    stored = device.keep(next);
    show(next);
  }

  /** One request. Answers whether the server took it. */
  async function request(): Promise<boolean> {
    const { batch, pending, round } = batched(latest());
    const answer = await (
      batch === null
        ? device.read()
        : device.send(batch.id, pending.slice(0, batch.count))
    ).catch((): SettingsAnswer<readonly Favorite[]> => ({
      kind: 'refused',
      status: 0,
      error: null,
    }));
    if (closed || (answer.kind === 'refused' && !refusedForGood(answer.status)))
      return false;
    const now = latest();
    if (now.round !== round) {
      again = true;
      return true;
    }
    const count = batch?.count ?? 0;
    if (answer.kind === 'refused' && count > 1) {
      // One change that the server never takes must not stop the others.
      const half = { id: generateUUID(), count: Math.floor(count / 2) };
      keep({ ...now, batch: half, round: round + 1 });
      return true;
    }
    keep({
      items: answer.kind === 'stored' ? answer.settings : now.items,
      pending: now.pending.slice(count),
      batch: null,
      round: round + 1,
    });
    return true;
  }

  /** The copy with its oldest changes in a batch, when there are some. */
  function batched(now: HeldFavourites): HeldFavourites {
    const count = Math.min(now.pending.length, changesPerRequest);
    if (now.batch !== null || count === 0) return now;
    const next = { ...now, batch: { id: generateUUID(), count } };
    keep(next);
    return next;
  }

  async function sync(): Promise<void> {
    if (running) {
      again = true;
      return;
    }
    running = true;
    clearTimeout(retry);
    let taken = true;
    await device
      .alone(async () => {
        do {
          again = false;
          taken = await request();
        } while (taken && !closed && (again || latest().pending.length > 0));
      })
      .catch(() => {
        taken = false;
      });
    running = false;
    if (!taken && !closed && held.pending.length > 0)
      retry = setTimeout(() => void sync(), retryMs);
  }

  return {
    list: (): readonly Favorite[] => list,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    change: (changes: readonly FavoriteChange[]): void => {
      if (changes.length === 0) return;
      const now = latest();
      keep({ ...now, pending: [...now.pending, ...changes] });
      void sync();
    },
    /** Shows the copy again after another tab wrote it. */
    reload(): void {
      show(latest());
    },
    sync,
    /** Sends and retries until the returned function runs. */
    open(): () => void {
      closed = false;
      void sync();
      return () => {
        closed = true;
        clearTimeout(retry);
      };
    },
  };
}
