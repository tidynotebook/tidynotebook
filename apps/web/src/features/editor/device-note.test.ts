import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  FileSaveSnapshot,
  LocalCachedNote,
  LocalChange,
  NoteDocument,
} from '@tidynotebook/sync';
import { endClosedNote } from './closing-notes.ts';
import {
  acceptanceOf,
  createDeviceOpens,
  keepsEditor,
  maximumOpenReads,
  readDeviceNote,
  readForOpen,
  watchDeviceNote,
  type DeviceNoteStore,
  type DeviceOpens,
  type DeviceRead,
  type WatchedStore,
} from './device-note.ts';

const identity = {
  accountId: 'account-one',
  workspaceId: 'workspace-one',
  fileId: 'note-one',
};

const cachedNote: LocalCachedNote = {
  fileId: 'note-one',
  path: 'Folder/Note one.md',
  text: 'held text',
  deleted: false,
  workingCopyId: 'copy-one',
  sequence: 3,
  baseRevisionId: 'revision-one',
  stale: false,
  acceptedText: null,
  acceptedPath: 'Folder/Note one.md',
  acceptedRevisionId: 'revision-one',
  document: null,
  unversioned: false,
};

const saveSnapshot: FileSaveSnapshot = {
  fileId: 'note-one',
  path: 'Folder/Note one.md',
  deleted: false,
  latestDraftSequence: null,
  latestMutationId: null,
  queueState: null,
  acceptedHeadRevisionId: 'revision-one',
  localHeadRevisionId: 'revision-one',
  awaitsRestore: false,
  hasUncheckpointedDraft: false,
};

/**
 * A store that answers the reads of an open from fixed rows.
 *
 * The cached read carries the document of the note, as the store reads the
 * two in one transaction.
 */
function storeOf(
  note: LocalCachedNote | null,
  document: NoteDocument | null,
  snapshot: FileSaveSnapshot = saveSnapshot,
): DeviceNoteStore {
  return {
    readCachedNote: () =>
      Promise.resolve(note === null ? null : { ...note, document }),
    readFileSaveSnapshot: () => Promise.resolve(snapshot),
  };
}

await test('a note with its document opens from the device', async () => {
  // The open gave the editor the bytes alone, so the editor took its generation
  // from a later read, which could be a new one.
  const bytes = new Uint8Array([1, 2, 3]);
  const status = await readDeviceNote(
    storeOf(cachedNote, { bytes, epoch: 2 }),
    identity,
  );

  assert.deepEqual(status, {
    kind: 'ready',
    path: 'Folder/Note one.md',
    text: 'held text',
    headRevisionId: 'revision-one',
    acceptedRevisionId: 'revision-one',
    awaitsRestore: false,
    workingCopyId: 'copy-one',
    sequence: 3,
    document: { bytes, epoch: 2 },
    unversioned: false,
  });
});

await test('an open reads the device after the closed editor of the note ended', async () => {
  const last = Promise.withResolvers<void>();
  const reads: string[] = [];
  const store = {
    ...storeOf(cachedNote, { bytes: new Uint8Array([1]), epoch: 1 }),
    readCachedNote: async (_account: string, _area: string, file: string) => {
      reads.push(file);
      return cachedNote;
    },
    subscribe: () => () => {},
  };
  endClosedNote(
    { ...identity, store },
    { ended: last.promise, giveUp: () => {}, freeze: () => {} },
  );
  const opened = readDeviceNote(store, identity);
  await readDeviceNote(store, { ...identity, fileId: 'note-two' });
  assert.deepEqual(reads, ['note-two']);
  last.resolve();
  await opened;
  assert.deepEqual(reads, ['note-two', 'note-one']);
});

await test('a note of the server without its document asks the server', async () => {
  // The editor would start that note from Markdown on this device, so the
  // server read opens it instead.
  assert.equal(
    await readDeviceNote(storeOf(cachedNote, null), identity),
    'missing',
  );
});

await test('a note that only this device holds opens without a document', async () => {
  const status = await readDeviceNote(
    storeOf(cachedNote, null, {
      ...saveSnapshot,
      acceptedHeadRevisionId: null,
    }),
    identity,
  );

  assert.ok(typeof status === 'object' && status.kind === 'ready');
  assert.equal(acceptanceOf(status), 'unsent');
});

await test('a restored note tells that the server still has it in Trash', async () => {
  for (const [awaitsRestore, acceptance] of [
    [true, 'restoring'],
    [false, 'accepted'],
  ] as const) {
    const status = await readDeviceNote(
      storeOf(
        cachedNote,
        { bytes: new Uint8Array([1]), epoch: 1 },
        { ...saveSnapshot, awaitsRestore },
      ),
      identity,
    );
    assert.ok(typeof status === 'object' && status.kind === 'ready');
    assert.equal(acceptanceOf(status), acceptance);
  }
});

await test('a deleted note opens as deleted and an unknown one asks the server', async () => {
  assert.deepEqual(
    await readDeviceNote(
      storeOf({ ...cachedNote, deleted: true }, null),
      identity,
    ),
    { kind: 'deleted', path: 'Folder/Note one.md' },
  );
  assert.equal(await readDeviceNote(storeOf(null, null), identity), 'missing');
});

await test('a failed read of the device differs from a cache miss', async () => {
  const failing: DeviceNoteStore = {
    ...storeOf(cachedNote, null),
    readCachedNote: () => Promise.reject(new Error('blocked')),
  };

  assert.equal(await readDeviceNote(failing, identity), 'failed');
});

/** A store whose announcements of change the test makes itself. */
type FakeStore = WatchedStore & {
  readonly announce: (change: LocalChange) => void;
  readonly watchers: () => number;
};

function fakeStore(): FakeStore {
  const listeners = new Set<(change: LocalChange) => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    announce(change) {
      for (const listener of [...listeners]) listener(change);
    },
    watchers: () => listeners.size,
  };
}

/** A read and a hold that the test settles itself, so no test waits on a clock. */
function controlled(): {
  readonly opens: DeviceOpens<FakeStore>;
  readonly reads: () => number;
  readonly answer: (status: DeviceRead) => void;
  readonly spend: () => void;
} {
  let count = 0;
  let answer: (status: DeviceRead) => void = () => undefined;
  let spend: () => void = () => undefined;
  const opens = createDeviceOpens<FakeStore>(
    () => {
      count += 1;
      return new Promise((resolve) => {
        answer = resolve;
      });
    },
    () =>
      new Promise((resolve) => {
        spend = resolve;
      }),
  );
  return {
    opens,
    reads: () => count,
    answer: (status) => answer(status),
    spend: () => spend(),
  };
}

const heldNote: DeviceRead = {
  kind: 'ready',
  path: 'Note one.md',
  text: 'held text',
  headRevisionId: 'revision-one',
  acceptedRevisionId: 'revision-one',
  sequence: 0,
};

await test('every ask of one note reads the device once', async () => {
  // React asks a suspended screen for the read on each render. A new read
  // each time would never settle.
  const { opens, reads, answer } = controlled();
  const store = fakeStore();
  const first = opens.open(store, identity);

  assert.equal(opens.open(store, identity), first);
  assert.equal(opens.peek(store, identity), first);
  assert.equal(reads(), 1);
  answer(heldNote);
  assert.equal(await first.held, heldNote);
  assert.equal(await first.read, heldNote);
});

await test('a read that outlasts the hold answers slow and keeps its answer', async () => {
  const { opens, answer, spend } = controlled();
  const opened = opens.open(fakeStore(), identity);

  spend();
  assert.equal(await opened.held, 'slow');
  answer(heldNote);
  assert.equal(await opened.read, heldNote);
});

await test('leaving a pending read releases the entry and its watch when it settles', async () => {
  const { opens, reads, answer } = controlled();
  const store = fakeStore();
  const first = opens.acquire(store, identity);
  first.release();
  const replay = opens.acquire(store, identity);
  assert.equal(replay.opened, first.opened);
  assert.equal(reads(), 1);
  replay.release();
  assert.equal(store.watchers(), 1);

  answer(heldNote);
  assert.equal(await first.opened.read, heldNote);
  assert.equal(opens.peek(store, identity), null);
  assert.equal(store.watchers(), 0);
});

await test('a settled Suspense preview has no watch and the mounted loader can invalidate it', async () => {
  const { opens, answer } = controlled();
  const store = fakeStore();
  const preview = opens.open(store, identity);
  answer(heldNote);
  assert.equal(await preview.held, heldNote);
  assert.equal(store.watchers(), 0);
  assert.equal(opens.open(store, identity), preview);

  opens.invalidatePreview(store, { ...identity, kind: 'draft' });
  assert.equal(opens.peek(store, identity), null);
  const next = opens.open(store, identity);
  assert.notEqual(next, preview);
  answer(heldNote);
  await next.held;
  opens.clearPreview(store, identity);
  assert.equal(opens.peek(store, identity), null);
  assert.equal(store.watchers(), 0);
});

await test('leaving a Suspense preview drops its entry when the abandoned read settles', async () => {
  const { opens, answer } = controlled();
  const store = fakeStore();
  const abandoned = opens.open(store, identity);
  answer(heldNote);
  const next = opens.open(store, { ...identity, fileId: 'note-two' });

  await abandoned.read;
  assert.equal(opens.peek(store, identity), null);
  assert.equal(store.watchers(), 1);
  answer(heldNote);
  await next.read;
  assert.equal(store.watchers(), 0);
});

await test('a note only the server can open answers server', async () => {
  const { opens, answer } = controlled();
  const opened = opens.open(fakeStore(), identity);

  answer('missing');
  assert.equal(await opened.held, 'server');
});

await test('a forgotten read is never answered again', async () => {
  // The screen forgets the reads once it holds a note, so a later open reads
  // what the device holds then, and not an answer that is old.
  const { opens, reads } = controlled();
  const store = fakeStore();
  const first = opens.open(store, identity);

  opens.forget(store);
  assert.equal(opens.peek(store, identity), null);
  assert.notEqual(opens.open(store, identity), first);
  assert.equal(reads(), 2);
});

await test('the reads of one note stay apart per workspace and per store', () => {
  const { opens, reads } = controlled();
  const store = fakeStore();
  opens.open(store, identity);
  opens.open(store, { ...identity, workspaceId: 'workspace-two' });
  opens.open(fakeStore(), identity);

  assert.equal(reads(), 3);
});

await test('a change of the note drops its kept read', () => {
  // A navigation can start a read and leave it. A later open of that note
  // must not mount the editor on an answer that a later write replaced.
  const { opens, reads } = controlled();
  const store = fakeStore();
  const first = opens.open(store, identity);

  store.announce({ ...identity, kind: 'draft' });
  assert.equal(opens.peek(store, identity), null);
  assert.equal(store.watchers(), 0);
  assert.notEqual(opens.open(store, identity), first);
  assert.equal(reads(), 2);
});

await test('a change of another note keeps the kept read', () => {
  const { opens } = controlled();
  const store = fakeStore();
  const first = opens.open(store, identity);

  store.announce({ ...identity, fileId: 'note-two', kind: 'draft' });
  store.announce({
    ...identity,
    workspaceId: 'workspace-two',
    fileId: null,
    kind: 'cursor',
  });
  assert.equal(opens.peek(store, identity), first);
  // A change that names no file can change any note, so it drops the read.
  store.announce({ ...identity, fileId: null, kind: 'reset' });
  assert.equal(opens.peek(store, identity), null);
});

await test('forgetting the reads ends their watch over the store', () => {
  const { opens } = controlled();
  const store = fakeStore();
  opens.open(store, identity);
  opens.open(store, { ...identity, fileId: 'note-two' });

  assert.equal(store.watchers(), 2);
  opens.forget(store);
  assert.equal(store.watchers(), 0);
});

await test('a restore before subscription is read without another store event', async () => {
  const store = fakeStore();
  const seen: (LocalCachedNote | null)[] = [];
  const stop = watchDeviceNote(
    { ...store, readCachedNote: () => Promise.resolve(cachedNote) },
    identity,
    (note) => seen.push(note),
    () => assert.fail('unexpected purge'),
  );
  await Promise.resolve();
  assert.deepEqual(seen, [cachedNote]);
  stop();
  assert.equal(store.watchers(), 0);
});

await test('an older deleted read cannot replace a newer restore or a purge', async () => {
  const store = fakeStore();
  const before = Promise.withResolvers<LocalCachedNote | null>();
  let reads = 0;
  const seen: (LocalCachedNote | null)[] = [];
  let purged = false;
  const stop = watchDeviceNote(
    {
      ...store,
      readCachedNote: () =>
        ++reads === 1 ? before.promise : Promise.resolve(cachedNote),
    },
    identity,
    (note) => seen.push(note),
    () => {
      purged = true;
    },
  );
  store.announce({ ...identity, kind: 'file' });
  await Promise.resolve();
  before.resolve({ ...cachedNote, deleted: true });
  await Promise.resolve();
  assert.deepEqual(seen, [cachedNote]);
  store.announce({ ...identity, kind: 'file' });
  store.announce({ ...identity, kind: 'purge' });
  await Promise.resolve();
  assert.equal(purged, true);
  assert.equal(seen.length, 1);
  stop();
});

await test('only a current failed watch read requests fallback', async () => {
  const store = fakeStore();
  const first = Promise.withResolvers<LocalCachedNote | null>();
  const current = Promise.withResolvers<LocalCachedNote | null>();
  const purged = Promise.withResolvers<LocalCachedNote | null>();
  const closed = Promise.withResolvers<LocalCachedNote | null>();
  const reads = [first, current, purged, closed];
  const seen: (LocalCachedNote | null)[] = [];
  const stop = watchDeviceNote(
    {
      ...store,
      readCachedNote: () => {
        const read = reads.shift();
        assert.ok(read);
        return read.promise;
      },
    },
    identity,
    (note) => seen.push(note),
    () => {},
  );
  store.announce({ ...identity, kind: 'file' });
  current.reject(new Error('current read failed'));
  await current.promise.catch(() => {});
  assert.deepEqual(seen, [null]);
  first.reject(new Error('old read failed'));
  await first.promise.catch(() => {});
  assert.deepEqual(seen, [null]);
  store.announce({ ...identity, kind: 'file' });
  store.announce({ ...identity, kind: 'purge' });
  purged.reject(new Error('purged read failed'));
  await purged.promise.catch(() => {});
  assert.deepEqual(seen, [null]);
  store.announce({ ...identity, kind: 'file' });
  stop();
  closed.reject(new Error('closed read failed'));
  await closed.promise.catch(() => {});
  assert.deepEqual(seen, [null]);
});

await test('an open editor stays for a new head and not for a new document', () => {
  const ready = {
    kind: 'ready',
    path: 'Note one.md',
    text: 'held text',
    headRevisionId: 'revision-one',
    acceptedRevisionId: 'revision-one',
    sequence: 0,
    document: { bytes: new Uint8Array([1]), epoch: 1 },
  } as const;
  const moved = { ...ready, headRevisionId: 'revision-two', text: 'newer' };
  assert.equal(keepsEditor(ready, moved), true);
  assert.equal(keepsEditor({ ...ready, document: null }, moved), true);
  assert.equal(keepsEditor(null, moved), false);
  assert.equal(
    keepsEditor(ready, {
      ...moved,
      document: { bytes: new Uint8Array([2]), epoch: 2 },
    }),
    false,
  );
  assert.equal(
    keepsEditor(ready, {
      ...moved,
      recovery: {
        workingCopyId: 'copy-one',
        draftText: 'draft',
        acceptedText: 'accepted',
        acceptedRevisionId: 'revision-two',
      },
    }),
    false,
  );
  assert.equal(
    keepsEditor(ready, { kind: 'deleted', path: 'Note one.md' }),
    false,
  );
});

/** One loader that reads a note while the test changes the store. */
function opening() {
  const { opens, reads, answer } = controlled();
  const store = fakeStore();
  let hasLeft = false;
  let release: () => void = () => undefined;
  const result = readForOpen(opens, store, identity, {
    hasLeft: () => hasLeft,
    hold: (next) => {
      release = next;
    },
  });
  /** Announces the changes, then answers the read that they came into. */
  const during = async (
    changes: readonly LocalChange[],
    status: DeviceRead = heldNote,
  ): Promise<void> => {
    for (const change of changes) store.announce(change);
    answer(status);
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  };
  return {
    opens,
    store,
    reads,
    during,
    result,
    release: () => release(),
    leave: () => {
      hasLeft = true;
    },
  };
}

const workspaceChange = { ...identity, fileId: null, kind: 'task' } as const;

await test('an open that no change meets reads the device once', async () => {
  const { during, reads, result, release, store } = opening();
  await during([]);
  assert.deepEqual(await result, { device: heldNote, isCurrent: true });
  assert.equal(reads(), 1);
  release();
  assert.equal(store.watchers(), 0);
});

await test('a change during the read costs one more read', async () => {
  const newer = { ...heldNote, text: 'newer text' };
  const { during, reads, result } = opening();
  await during([{ ...identity, kind: 'draft' }]);
  await during([], newer);
  assert.deepEqual(await result, { device: newer, isCurrent: true });
  assert.equal(reads(), 2);
});

await test('a store that changes during each read still opens the note', async () => {
  const { during, reads, result, release, store } = opening();
  for (let read = 0; read < maximumOpenReads; read += 1)
    await during([workspaceChange]);
  assert.deepEqual(await result, { device: heldNote, isCurrent: false });
  assert.equal(reads(), maximumOpenReads);
  release();
  assert.equal(store.watchers(), 0);
});

await test('no answer from before a reset opens the note', async () => {
  // The reset can come after another change that replaced the read already.
  const reset = { ...identity, fileId: null, kind: 'reset' } as const;
  const { during, reads, result } = opening();
  for (let read = 1; read < maximumOpenReads; read += 1)
    await during([workspaceChange]);
  await during([workspaceChange, reset]);
  assert.equal(reads(), maximumOpenReads + 1);
  await during([], 'missing');
  assert.deepEqual(await result, { device: 'missing', isCurrent: true });
});

await test('a forgotten read does not open the note', async () => {
  const { opens, store, during, reads, result } = opening();
  for (let read = 1; read < maximumOpenReads; read += 1)
    await during([workspaceChange]);
  opens.forget(store);
  await during([]);
  assert.equal(reads(), maximumOpenReads + 1);
  await during([]);
  assert.deepEqual(await result, { device: heldNote, isCurrent: true });
});

await test('a loader that left takes no answer', async () => {
  const { during, leave, reads, result, release, store } = opening();
  leave();
  await during([workspaceChange]);
  assert.equal(await result, null);
  assert.equal(reads(), 1);
  release();
  assert.equal(store.watchers(), 0);
});
