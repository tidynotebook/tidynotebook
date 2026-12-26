/**
 * The IndexedDB implementation of the local persistence port.
 *
 * Two transaction boundaries matter, and they come from the design:
 *
 * - A draft save is one short transaction that writes one draft record. The
 *   target is at most 150 ms after input, so recovery state becomes durable
 *   promptly.
 * - A checkpoint is one transaction that writes the content, the immutable
 *   checkpoint with its parent, the local head, and the queue entry. Either
 *   all of them exist or none does, so a queued mutation always has the bytes
 *   it refers to and a stored checkpoint always has a parent.
 *
 * The store is opened for one server origin and every key starts with that
 * origin, the account, and the workspace. A caller names its account on every
 * method, so one account cannot reach the records of another.
 *
 * The clock and the identifier source are injected, so a test produces the
 * same records twice.
 *
 * `openLocalStore` is the composition root. It opens the database, checks the
 * schema, builds one `LocalStoreContext`, and assembles the full port from the
 * area modules: drafts, versions, file actions, queue and receipts, recovery,
 * Reviews, preferences, and snapshot. The area modules never touch the invalidation
 * channel, so the messaging and the subscription stay here.
 */
import { generateUUID } from '@tidynotebook/core';
import {
  LocalStorageError,
  type LocalChange,
  type LocalStore,
} from '@tidynotebook/sync';
import { createDatabase, defaultDatabaseName, guard } from '../database.ts';
import { ensureSchema } from '../migrations.ts';
import { localChangeOf } from './channel.ts';
import { noExitCopies, type ExitCopies } from './exit-copies.ts';
import { createFilesSlice } from './files.ts';
import { createLegacySlice } from './legacy.ts';
import { createOnDemandSlices, loadFirstSyncCode } from './on-demand.ts';
import { createKeepNoteWork } from './page-exit.ts';
import { createPreferencesSlice } from './preferences.ts';
import { createTaskQueue } from './tasks.ts';
import { createReviewsSlice } from './reviews.ts';
import type { LocalStoreContext } from './shared.ts';

/** One reference-counted invalidation bus used without browser messaging. */
type FallbackBus = {
  readonly listeners: Set<(change: LocalChange) => void>;
  stores: number;
};

/** In-process invalidation buses used when browser messaging is unavailable. */
const fallbackBuses = new Map<string, FallbackBus>();

/** The wait before another try to open a connection that the browser closed. */
const reopenRetryMs = 2000;

/** How long an open waits for the work of an earlier page. */
const restoreLimitMs = 3000;

/** The wait for the tab that wrote a copy, which removes it after its write. */
const otherTabMs = 2000;

/** What `openLocalStore` accepts. */
export type LocalStoreOptions = {
  /** The IndexedDB factory. Node tests inject `fake-indexeddb`. */
  readonly indexedDB?: IDBFactory;
  /** The key range constructor that belongs to the injected factory. */
  readonly IDBKeyRange?: typeof IDBKeyRange;
  /** The database name. A test uses its own so runs stay isolated. */
  readonly databaseName?: string;
  /** The clock, in milliseconds. */
  readonly now?: () => number;
  /** The source of client generated identifiers. */
  readonly id?: () => string;
  /** The device identity. The stored one is used when this is absent. */
  readonly deviceId?: string;
  /** Where a page that ends copies its last note work. */
  readonly exitCopies?: ExitCopies;
};

/**
 * Opens the local database of one server origin.
 *
 * The schema check runs before the store is returned, so an interrupted
 * migration is completed or refused before any note is written.
 */
export async function openLocalStore(
  serverOrigin: string,
  options: LocalStoreOptions = {},
): Promise<LocalStore> {
  if (serverOrigin === '')
    throw new LocalStorageError('unavailable', 'the server origin is empty');
  loadFirstSyncCode();
  const clock = options.now ?? Date.now;
  const newId = options.id ?? ((): string => generateUUID());
  const nowIso = (): string => new Date(clock()).toISOString();
  const channelName = `tidynotebook-local-${options.databaseName ?? defaultDatabaseName}`;
  const canBroadcast =
    typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined';
  const fallbackBus = !canBroadcast
    ? (fallbackBuses.get(channelName) ??
      (() => {
        const created: FallbackBus = { listeners: new Set(), stores: 0 };
        fallbackBuses.set(channelName, created);
        return created;
      })())
    : null;
  if (fallbackBus !== null) fallbackBus.stores += 1;
  const listeners =
    fallbackBus?.listeners ?? new Set<(change: LocalChange) => void>();
  const ownedListeners = new Set<(change: LocalChange) => void>();
  const channel = canBroadcast ? new BroadcastChannel(channelName) : null;
  let messagingClosed = false;
  const closeMessaging = (): void => {
    if (messagingClosed) return;
    messagingClosed = true;
    channel?.close();
    for (const listener of ownedListeners) listeners.delete(listener);
    ownedListeners.clear();
    if (fallbackBus !== null) {
      fallbackBus.stores -= 1;
      if (fallbackBus.stores === 0) fallbackBuses.delete(channelName);
    }
  };
  const notify = (change: LocalChange): void => {
    for (const listener of listeners) listener(change);
  };
  if (channel !== null)
    channel.onmessage = (event: MessageEvent<unknown>): void => {
      const change = localChangeOf(event.data);
      if (change !== null) notify(change);
    };
  // Every listener hears the same change, in this tab and in every other.
  // A `document` change names its writer, so only the editor that wrote it
  // skips it.
  const publish = (change: LocalChange): void => {
    notify(change);
    channel?.postMessage(change);
  };
  const backend: {
    indexedDB?: IDBFactory;
    IDBKeyRange?: typeof IDBKeyRange;
  } = {};
  if (options.indexedDB !== undefined) backend.indexedDB = options.indexedDB;
  if (options.IDBKeyRange !== undefined)
    backend.IDBKeyRange = options.IDBKeyRange;
  const { db, tables, abortAll } = createDatabase(
    options.databaseName ?? defaultDatabaseName,
    backend,
  );
  let deviceId: string;
  try {
    await guard('opening the local database', async () => {
      await db.open();
    });
    const schema = await guard('checking the local schema', () =>
      ensureSchema(tables, newId),
    );
    deviceId = options.deviceId ?? schema.meta.deviceId;
  } catch (error: unknown) {
    closeMessaging();
    db.close();
    throw error;
  }

  // Dexie closes the connection on cached page exit, and a browser can close
  // it while the page is in the background. Without a connection the tab also
  // loses the sender lease, so it would send nothing until a reload. A newer
  // version of the database in another tab closes it for good.
  let finished = false;
  let opening = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reopenAfter = (ms: number): void => {
    clearTimeout(timer);
    timer = setTimeout(reopen, ms);
  };
  const reopen = (): void => {
    if (
      finished ||
      opening ||
      db.isOpen() ||
      globalThis.document?.visibilityState === 'hidden'
    )
      return;
    clearTimeout(timer);
    opening = true;
    db.open().then(
      () => {
        opening = false;
      },
      () => {
        opening = false;
        reopenAfter(reopenRetryMs);
      },
    );
  };
  db.on('versionchange', () => {
    finished = true;
  });
  // Dexie also reports a failed open as a close.
  db.on('close', () => {
    if (!finished && !opening) reopenAfter(0);
  });
  globalThis.addEventListener?.('pageshow', reopen);
  globalThis.document?.addEventListener('visibilitychange', reopen);

  const ctx: LocalStoreContext = {
    serverOrigin,
    deviceId,
    db,
    tables,
    clock,
    newId,
    nowIso,
    publish,
  };

  const copies = options.exitCopies ?? noExitCopies;
  const restore = async (): Promise<void> => {
    if (copies.all().length === 0) return;
    const { restoreExitCopies } = await import('./restore-exit-copies.ts');
    await restoreExitCopies(ctx, copies);
  };
  // The copies stay after a failure, and the next restore tries again.
  const tryRestore = (): Promise<void> => restore().catch(() => {});
  let restoreTimer: ReturnType<typeof setTimeout> | undefined;
  const restoreLater = (): void => {
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(() => void tryRestore(), otherTabMs);
  };
  const stopHearing = copies.onWrite(restoreLater);
  if (copies.all().length > 0) {
    // Each reader must see this work, and a blocked database must not keep the
    // application closed.
    let limit: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      tryRestore(),
      new Promise((resolve) => {
        limit = setTimeout(resolve, restoreLimitMs);
      }),
    ]);
    clearTimeout(limit);
  }

  const onDemand = createOnDemandSlices(ctx);
  const store: LocalStore = {
    serverOrigin,
    deviceId,

    subscribe(listener: (change: LocalChange) => void): () => void {
      listeners.add(listener);
      ownedListeners.add(listener);
      return () => {
        ownedListeners.delete(listener);
        listeners.delete(listener);
      };
    },

    ...onDemand,
    // These three decide what stays and what goes to the server, so they must
    // know the last work of each page.
    async waitingWords(...args) {
      await tryRestore();
      return onDemand.waitingWords(...args);
    },
    async clearIdleAccounts(...args) {
      await restore();
      return onDemand.clearIdleAccounts(...args);
    },
    async workspaceAccessCopies(...args) {
      await restore();
      return onDemand.workspaceAccessCopies(...args);
    },
    keepNoteWork: createKeepNoteWork(ctx, abortAll, copies),
    tasks: createTaskQueue(ctx),
    ...createReviewsSlice(ctx),
    ...createPreferencesSlice(ctx),
    ...createFilesSlice(ctx),
    ...createLegacySlice(ctx),

    close(): Promise<void> {
      finished = true;
      clearTimeout(timer);
      clearTimeout(restoreTimer);
      stopHearing();
      globalThis.removeEventListener?.('pageshow', reopen);
      globalThis.document?.removeEventListener('visibilitychange', reopen);
      closeMessaging();
      db.close();
      return Promise.resolve();
    },
  };
  return store;
}
