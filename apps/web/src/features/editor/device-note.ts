/**
 * The read that opens one note from this device, and the one open read of
 * each note that a navigation waits for.
 *
 * The snapshot and the feed keep the text and the document of every note on
 * this device, so a note that a person opens is almost always here already.
 * The note screen suspends on this read while the router holds the screen a
 * person left, so the next note replaces the last one in one commit and no
 * placeholder shows between them. A read that lasts longer than the hold
 * answers `slow`, and the screen then shows the placeholder, so a click never
 * waits without an answer.
 *
 * React asks for the read again on each render until it settles, so the read
 * of one note must be the same promise each time. `createDeviceOpens` keeps
 * that promise outside the screen, because a screen that has not committed
 * keeps no state of its own. A kept read is only as new as the store: any
 * change of its note drops it, so no open mounts the editor on an answer that
 * a later write replaced.
 */
import type {
  LocalCachedNote,
  LocalChange,
  LocalStore,
} from '@tidynotebook/sync';
import {
  opensFromDevice,
  noteRecoveryFor,
  type DeviceOpen,
  type NoteLoadIdentity,
  type NoteLoadStatus,
} from '../../lib/note-load-state.ts';
import { closedNotesEnd } from './closing-notes.ts';
import { openedGeneration } from './head-replaced.ts';

/** The reads of the local store that open one note. */
export type DeviceNoteStore = Pick<
  LocalStore,
  'readCachedNote' | 'readFileSaveSnapshot'
>;

export type DeviceRead =
  Extract<NoteLoadStatus, { kind: 'ready' | 'deleted' }> | 'missing' | 'failed';

/** Reads the device snapshot and distinguishes a miss from a read failure. */
export async function readDeviceNote(
  store: DeviceNoteStore,
  identity: NoteLoadIdentity,
): Promise<DeviceRead> {
  const { accountId, workspaceId, fileId } = identity;
  try {
    await closedNotesEnd(store, identity);
    const cached = await store.readCachedNote(accountId, workspaceId, fileId);
    if (cached === null) return 'missing';
    if (cached.deleted) return { kind: 'deleted', path: cached.path };
    // The editor binds to the document of the note, and the cached read
    // gives it with the text from one moment. A document read apart from the
    // text could hold work that arrived between the two reads, and the open
    // would write that difference as new work of this device.
    const document = cached.document;
    const held = await store.readFileSaveSnapshot(
      accountId,
      workspaceId,
      fileId,
    );
    if (!opensFromDevice(document?.bytes ?? null, held.acceptedHeadRevisionId))
      return 'missing';
    const recovery = noteRecoveryFor(cached);
    return {
      kind: 'ready',
      path: cached.path,
      text: cached.text,
      headRevisionId: cached.baseRevisionId,
      acceptedRevisionId: held.acceptedHeadRevisionId,
      awaitsRestore: held.awaitsRestore,
      workingCopyId: cached.workingCopyId,
      sequence: cached.sequence,
      ...(recovery === null ? {} : { recovery }),
      document,
      unversioned: cached.unversioned,
    };
  } catch {
    return 'failed';
  }
}

/**
 * What the server has of a note when its editor opens. `restoring` means that
 * the note came back from Trash on this device, and the server refuses to open
 * its live room until it gets the restore.
 */
export type NoteAcceptanceState = 'accepted' | 'restoring' | 'unsent';

export const acceptanceOf = ({
  acceptedRevisionId,
  awaitsRestore,
}: Pick<
  Extract<NoteLoadStatus, { kind: 'ready' }>,
  'acceptedRevisionId' | 'awaitsRestore'
>): NoteAcceptanceState =>
  acceptedRevisionId === null
    ? 'unsent'
    : awaitsRestore === true
      ? 'restoring'
      : 'accepted';

/**
 * Whether the editor on the screen stays for a new read of its note.
 *
 * The session of an open editor joins the stored document and takes the new
 * head itself, so a new editor would only end the typing of the person. A
 * deletion, a recovery and a new generation of the document need a new screen.
 */
export function keepsEditor(
  shown: Extract<NoteLoadStatus, { kind: 'ready' }> | null,
  read: Extract<DeviceRead, object>,
): boolean {
  return (
    shown !== null &&
    read.kind === 'ready' &&
    read.recovery === undefined &&
    openedGeneration(shown.document) === openedGeneration(read.document)
  );
}

/** What the open reads need of a store: its announcements of change. */
export type WatchedStore = Pick<LocalStore, 'subscribe'>;

/** Whether one change of the store can change what a note reads as. */
function touchesNote(change: LocalChange, identity: NoteLoadIdentity): boolean {
  return (
    change.accountId === identity.accountId &&
    change.workspaceId === identity.workspaceId &&
    (change.fileId === null || change.fileId === identity.fileId)
  );
}

/** Whether another device brought this note back from Trash. */
export const isRestoreOf = (
  change: LocalChange,
  identity: NoteLoadIdentity,
): boolean =>
  change.restored === true &&
  change.fileId !== null &&
  touchesNote(change, identity);

/** The open read of one note. */
export type DeviceOpenRead = {
  readonly read: Promise<DeviceRead>;
  readonly held: Promise<DeviceOpen>;
};

/** The hold of one loader on an open read. */
export type DeviceLease = {
  readonly opened: DeviceOpenRead;
  /** Whether the device lost or replaced its notes since the read started. */
  readonly isReset: () => boolean;
  readonly release: () => void;
};

export type DeviceOpens<Store extends WatchedStore> = {
  open(store: Store, identity: NoteLoadIdentity): DeviceOpenRead;
  acquire(store: Store, identity: NoteLoadIdentity): DeviceLease;
  peek(store: Store, identity: NoteLoadIdentity): DeviceOpenRead | null;
  clearPreview(store: Store, identity: NoteLoadIdentity): void;
  invalidatePreview(store: Store, change: LocalChange): void;
  forget(store: Store): void;
};

function keyOf(identity: NoteLoadIdentity): string {
  return JSON.stringify([
    identity.accountId,
    identity.workspaceId,
    identity.fileId,
  ]);
}

/** Keeps in-flight reads until they settle, even between effect setups. */
export function createDeviceOpens<Store extends WatchedStore>(
  readDevice: (store: Store, identity: NoteLoadIdentity) => Promise<DeviceRead>,
  wait: () => Promise<void>,
): DeviceOpens<Store> {
  type Entry = {
    readonly opened: DeviceOpenRead;
    holders: number;
    settled: boolean;
    isReset: boolean;
    stop: (() => void) | null;
  };
  const reads = new WeakMap<Store, Map<string, Entry>>();
  // Only the current Suspense preview keeps its settled promise for React.
  // Its owner is the mounted loader, whose store listener invalidates it.
  let preview: {
    store: Store;
    identity: NoteLoadIdentity;
    entry: Entry;
  } | null = null;

  function get(store: Store, identity: NoteLoadIdentity): Entry | undefined {
    const key = keyOf(identity);
    if (preview?.store === store && keyOf(preview.identity) === key)
      return preview.entry;
    return reads.get(store)?.get(key);
  }

  function drop(store: Store, key: string, entry: Entry): void {
    const entries = reads.get(store);
    if (entries?.get(key) === entry) entries.delete(key);
    if (preview?.entry === entry) preview = null;
  }

  function detach(store: Store, key: string, entry: Entry): void {
    entry.stop?.();
    entry.stop = null;
    const entries = reads.get(store);
    if (entries?.get(key) === entry) entries.delete(key);
  }

  function watch(store: Store, identity: NoteLoadIdentity, entry: Entry): void {
    if (entry.stop !== null) return;
    const key = keyOf(identity);
    const entries = reads.get(store) ?? new Map<string, Entry>();
    reads.set(store, entries);
    entries.set(key, entry);
    entry.stop = store.subscribe((change) => {
      if (!touchesNote(change, identity)) return;
      if (change.kind === 'reset') entry.isReset = true;
      drop(store, key, entry);
      // A loader that holds this read must still hear of a reset.
      if (entry.holders === 0) detach(store, key, entry);
    });
  }

  function start(store: Store, identity: NoteLoadIdentity): Entry {
    const entry = get(store, identity);
    if (entry !== undefined) return entry;
    const { promise: read, resolve } = Promise.withResolvers<DeviceRead>();
    const answered = read.then((status): DeviceOpen =>
      typeof status === 'string' ? 'server' : status,
    );
    const spent = wait().then((): DeviceOpen => 'slow');
    const next: Entry = {
      opened: { read, held: Promise.race([answered, spent]) },
      holders: 0,
      settled: false,
      isReset: false,
      stop: null,
    };
    watch(store, identity, next);
    const complete = (): void => {
      next.settled = true;
      if (next.holders === 0) detach(store, keyOf(identity), next);
    };
    void read.then(complete, complete);
    resolve(readDevice(store, identity));
    return next;
  }

  return {
    open(store, identity) {
      const entry = start(store, identity);
      preview = { store, identity, entry };
      return entry.opened;
    },
    acquire(store, identity) {
      const entry = start(store, identity);
      watch(store, identity, entry);
      entry.holders += 1;
      let held = true;
      return {
        opened: entry.opened,
        isReset: () => entry.isReset,
        release() {
          if (!held) return;
          held = false;
          entry.holders -= 1;
          if (entry.holders === 0 && entry.settled)
            detach(store, keyOf(identity), entry);
        },
      };
    },
    peek(store, identity) {
      return get(store, identity)?.opened ?? null;
    },
    clearPreview(store, identity) {
      if (
        preview?.store === store &&
        keyOf(preview.identity) === keyOf(identity)
      )
        preview = null;
    },
    invalidatePreview(store, change) {
      if (preview?.store === store && touchesNote(change, preview.identity))
        preview = null;
    },
    forget(store) {
      if (preview?.store === store) preview = null;
      for (const [key, entry] of reads.get(store) ?? []) {
        entry.isReset = true;
        detach(store, key, entry);
      }
    },
  };
}

/**
 * How many reads one open starts while the store changes. A store that changes
 * faster than one read would otherwise never open a note.
 */
export const maximumOpenReads = 3;

/**
 * Reads one note until the answer is current, or until the reads are spent.
 *
 * An open editor joins later work and hears of a purge, so it can start from
 * an answer that a change replaced. A reset takes or replaces the notes of the
 * device, so no answer from before it counts. `null` means that the loader
 * left.
 */
export async function readForOpen<Store extends WatchedStore>(
  opens: DeviceOpens<Store>,
  store: Store,
  identity: NoteLoadIdentity,
  loader: {
    readonly hasLeft: () => boolean;
    /** Takes the release of the read that the loader now holds. */
    readonly hold: (release: () => void) => void;
  },
): Promise<{
  readonly device: DeviceRead;
  readonly isCurrent: boolean;
} | null> {
  for (let reads = 1; ; reads += 1) {
    const lease = opens.acquire(store, identity);
    loader.hold(lease.release);
    const device = await lease.opened.read;
    if (loader.hasLeft()) return null;
    const isCurrent = opens.peek(store, identity) === lease.opened;
    if (isCurrent || (reads >= maximumOpenReads && !lease.isReset()))
      return { device, isCurrent };
    lease.release();
  }
}

/**
 * Watches the cached note and also reads it after subscribing. This closes
 * the gap between the loader read and the arrival of a restore. Only the
 * newest read can update the screen.
 */
export function watchDeviceNote(
  store: Pick<LocalStore, 'subscribe' | 'readCachedNote'>,
  identity: NoteLoadIdentity,
  onRead: (
    note: Awaited<ReturnType<LocalStore['readCachedNote']>>,
    fromChange: boolean,
  ) => void,
  onPurge: () => void,
): () => void {
  let sequence = 0;
  let stopped = false;
  /** Read the device note again and report it. Only the latest recheck reports its result. */
  const recheck = async (fromChange: boolean): Promise<void> => {
    const current = ++sequence;
    let note: LocalCachedNote | null = null;
    try {
      note = await store.readCachedNote(
        identity.accountId,
        identity.workspaceId,
        identity.fileId,
      );
    } catch {
      // A deleted note can retry through the loader when this read fails.
      // A ready editor keeps its buffer when no cached answer is available.
    }
    if (!stopped && current === sequence) onRead(note, fromChange);
  };
  const unsubscribe = store.subscribe((change) => {
    if (!touchesNote(change, identity)) return;
    if (change.kind === 'purge') {
      sequence += 1;
      onPurge();
    } else if (change.kind === 'file') void recheck(true);
  });
  void recheck(false);
  return () => {
    stopped = true;
    unsubscribe();
  };
}
