/**
 * Checks what a device keeps when its server goes back to an earlier state.
 *
 * A small model of the server takes each save as the real one does: it refuses
 * a save on a version that it does not know and work that it cannot join.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { contentDigest, generateUUID } from '@tidynotebook/core';
import {
  applyDocumentUpdate,
  documentStateVector,
  encodeDocumentDelta,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import type { LocalStore, QueueEntry } from '@tidynotebook/sync';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;

type ServerNote = {
  readonly revisionId: string;
  readonly path: string;
  readonly deleted: boolean;
  readonly document: Uint8Array;
  readonly serverTime: string;
};

type ServerState = {
  readonly cursor: number;
  readonly notes: ReadonlyMap<string, ServerNote>;
  readonly known: ReadonlySet<string>;
  /** The notes that somebody deleted for good. */
  readonly purged?: ReadonlySet<string>;
};

class Server {
  state: ServerState = { cursor: 0, notes: new Map(), known: new Set() };
  /** The minute of the next accepted version. */
  minute = 0;

  #accept(fileId: string, note: Omit<ServerNote, 'serverTime'>): void {
    this.minute += 1;
    this.state = {
      cursor: this.state.cursor + 1,
      notes: new Map(this.state.notes).set(fileId, {
        ...note,
        serverTime: new Date(
          Date.UTC(2026, 9, 3, 12, this.minute),
        ).toISOString(),
      }),
      known: new Set(this.state.known).add(note.revisionId),
    };
  }

  text(fileId: string): string | null {
    const note = this.state.notes.get(fileId);
    return note === undefined || note.deleted
      ? null
      : readDocumentText(note.document);
  }

  /** A version of another client. */
  write(fileId: string, text: string, path = `${fileId}.md`): void {
    const before = this.state.notes.get(fileId)?.document ?? startDocument('');
    const written = replaceDocumentText(before, text);
    assert.ok(written.ok);
    this.#accept(fileId, {
      revisionId: generateUUID(),
      path,
      deleted: false,
      document: written.value.document,
    });
  }

  /** Accepts one save of a device, or fails the test. */
  async save(store: LocalStore, { input }: QueueEntry): Promise<void> {
    for (const revision of input.revisions) {
      const note = this.state.notes.get(revision.fileId);
      const expected = input.expectedHeads[revision.fileId] ?? null;
      if (expected !== null) assert.ok(this.state.known.has(expected));
      assert.equal(expected === null, note === undefined);
      for (const parent of revision.parents)
        assert.ok(this.state.known.has(parent), 'the server knows the parent');
      const { restoredFrom } = revision;
      assert.ok(restoredFrom === null || this.state.known.has(restoredFrom));
      assert.ok(revision.content.kind === 'markdown');
      const { work } = revision.content.document;
      const before = note?.document ?? startDocument('');
      let document = before;
      if (work.kind === 'update') {
        const applied = applyDocumentUpdate(before, work.update);
        assert.ok(applied.ok, 'the work joins');
        document = applied.value.document;
      }
      this.#accept(revision.fileId, {
        revisionId: revision.id,
        path: revision.path,
        deleted: revision.deleted,
        document,
      });
    }
    await store.acknowledge('me', [
      {
        mutationId: input.mutationId,
        revisionIds: input.revisions.map(({ id }) => id),
        cursor: String(this.state.cursor),
        superseded: [],
        revisions: [],
      },
    ]);
  }
}

async function openDevice(
  t: TestContext,
  now = () => Date.UTC(2026, 9, 3, 13),
): Promise<LocalStore> {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
    now,
  });
  t.after(() => store.close());
  return store;
}

/** What the server answers with `unknown` when a device asks for a version. */
const isLost = (
  { known, purged }: ServerState,
  fileId: string,
  revisionId: string,
): boolean => !known.has(revisionId) && purged?.has(fileId) !== true;

/** Reads a snapshot as the engine does. Answers the notes that it sends back. */
async function takeSnapshot(
  store: LocalStore,
  { state }: Server,
  lostSave = false,
): Promise<number> {
  const token = generateUUID();
  const live = [...state.notes].filter(([, note]) => !note.deleted);
  const before = await store.readCursor(...place);
  const isRestored =
    lostSave || (before !== null && state.cursor < Number(before));
  const served = live.map(([fileId, { revisionId, path }]) => ({
    fileId,
    revisionId,
    path,
    fileKind: 'note' as const,
    deleted: false,
  }));
  const missing = await store.stageSnapshot(
    ...place,
    token,
    live.map(([, note]) => note.revisionId),
    String(state.cursor),
    before,
    'engine',
    [],
    undefined,
    served,
  );
  const read = live.filter(([, note]) => missing.includes(note.revisionId));
  await store.storeSnapshotRevisions(
    ...place,
    await Promise.all(
      read.map(async ([fileId, note]) => ({
        token,
        revisionId: note.revisionId,
        fileId,
        path: note.path,
        kind: 'note' as const,
        deleted: false,
        digest: await contentDigest(readDocumentText(note.document)),
        text: readDocumentText(note.document),
        document: note.document,
        epoch: 1,
        serverTime: note.serverTime,
      })),
    ),
  );
  const lostRevisions = new Set(
    (await store.versionsToCheck(...place, served)).flatMap(
      ({ fileId, revisionId }) =>
        isLost(state, fileId, revisionId) ? [revisionId] : [],
    ),
  );
  return store.activateSnapshot(token, [], { isRestored, lostRevisions });
}

/** Types one text in a closed note, and saves it as a version when asked. */
async function type(
  store: LocalStore,
  fileId: string,
  text: string,
  options: { readonly saves?: boolean; readonly path?: string } = {},
): Promise<void> {
  const held = await store.readCachedNote(...place, fileId);
  const before = held?.document?.bytes ?? startDocument('');
  const written = replaceDocumentText(before, text);
  assert.ok(written.ok);
  if (held?.document)
    await store.appendNoteWork(
      ...place,
      fileId,
      1,
      encodeDocumentDelta(written.value.document, documentStateVector(before)),
      'editor',
    );
  if (options.saves === false) return;
  const draft = {
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: held?.workingCopyId ?? `copy-${fileId}`,
    fileId,
    baseRevisionId: held?.baseRevisionId ?? null,
    text,
    path: options.path ?? held?.path ?? `${fileId}.md`,
    deleted: false,
    sequence: (held?.sequence ?? 0) + 1,
  };
  const entry = await store.checkpoint(
    draft,
    null,
    held?.document ? { kind: 'document', epoch: 1 } : 'text',
  );
  assert.ok(entry);
}

async function push(store: LocalStore, server: Server): Promise<number> {
  let sent = 0;
  for (;;) {
    const [next] = (await store.pending(...place)).filter(
      ({ state }) => state !== 'conflict',
    );
    if (next === undefined) return sent;
    await server.save(store, next);
    sent += 1;
  }
}

/** Makes the versions of the waiting words as the start of the app does. */
async function sendWords(store: LocalStore, server: Server): Promise<number> {
  for (const { fileId, sendsAtStart } of await store.waitingWords(...place)) {
    if (!sendsAtStart) continue;
    const note = await store.readCachedNote(...place, fileId);
    assert.ok(note?.document);
    assert.equal(note.stale, false);
    assert.equal(note.text, readDocumentText(note.document.bytes));
    await store.checkpoint(
      {
        accountId: 'me',
        workspaceId: 'area',
        workingCopyId: note.workingCopyId ?? generateUUID(),
        fileId,
        baseRevisionId: note.baseRevisionId,
        text: note.text,
        path: note.path,
        knownPath: note.path,
        deleted: false,
        sequence: note.sequence,
      },
      null,
      { kind: 'document', epoch: note.document.epoch },
    );
  }
  return push(store, server);
}

/** A note that server and device hold as `Old`. */
async function synced(t: TestContext, now?: () => number) {
  const server = new Server();
  server.write('note', 'Old\n');
  const store = await openDevice(t, now);
  await takeSnapshot(store, server);
  return { server, store, backup: server.state };
}

const textHere = async (
  store: LocalStore,
  fileId: string,
): Promise<string | null> =>
  (await store.readCachedNote(...place, fileId))?.text ?? null;

await test('accepted words that the server lost stay on the device and go back once', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  await takeSnapshot(store, server);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server), 1);
  assert.equal(await textHere(store, 'note'), 'Old\nNew\n');
  assert.equal(await sendWords(store, server), 1);
  assert.equal(server.text('note'), 'Old\nNew\n');

  assert.equal(await takeSnapshot(store, server), 0);
  assert.equal(await sendWords(store, server), 0);
});

await test('a deletion of words that the server lost goes back', async (t) => {
  const server = new Server();
  server.write('note', 'Keep\nRemove\n');
  const store = await openDevice(t);
  await takeSnapshot(store, server);
  const backup = server.state;
  await type(store, 'note', 'Keep\n');
  await push(store, server);
  await takeSnapshot(store, server);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server), 1);
  await sendWords(store, server);
  assert.equal(server.text('note'), 'Keep\n');
});

await test('a note that the server lost comes back with its file and its name', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'fresh', 'A new note\n', { path: 'Trips/Fresh.md' });
  await push(store, server);
  await takeSnapshot(store, server);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server), 1);
  assert.equal(await textHere(store, 'fresh'), 'A new note\n');
  // A second read before the note goes out must not take it away.
  await takeSnapshot(store, server);
  assert.equal(await textHere(store, 'fresh'), 'A new note\n');
  assert.equal(await sendWords(store, server), 1);
  assert.equal(server.text('fresh'), 'A new note\n');
  assert.equal(server.state.notes.get('fresh')?.path, 'Trips/Fresh.md');
});

await test('a note that is only gone from the live notes of the server is not sent', async (t) => {
  const { server, store } = await synced(t);
  const note = server.state.notes.get('note');
  assert.ok(note);
  server.state = {
    ...server.state,
    cursor: 0,
    notes: new Map([['note', { ...note, deleted: true }]]),
  };
  assert.equal(await takeSnapshot(store, server), 0);
  assert.equal(await sendWords(store, server), 0);
});

await test('a note in Trash on this device is not sent as a live note', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'fresh', 'A new note\n');
  await push(store, server);
  await takeSnapshot(store, server);
  await store.trashFiles(...place, ['fresh']);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server), 0);
  assert.equal(await sendWords(store, server), 0);
  assert.equal(server.text('fresh'), null);
});

await test('words that only a deleted draft has go to Needs attention when the server lost the note', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'fresh', 'A new note\n');
  await push(store, server);
  await takeSnapshot(store, server);
  await store.saveDraft({
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'late',
    fileId: 'fresh',
    baseRevisionId: null,
    text: 'A new note\nLast words\n',
    path: 'fresh.md',
    deleted: false,
    sequence: 1,
  });
  await store.trashFiles(...place, ['fresh']);

  server.state = backup;
  await takeSnapshot(store, server);
  assert.deepEqual(
    (await store.recover(...place)).map(({ text, code }) => [text, code]),
    [['A new note\nLast words\n', 'not_found']],
  );
  assert.equal(await store.readDraft(...place, 'late'), null);
});

await test('words that wait go out on the state that the server went back to', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  await takeSnapshot(store, server);
  await type(store, 'note', 'Old\nNew\nWaiting\n');
  await type(store, 'note', 'Old\nNew\nWaiting\nLater\n');
  await type(store, 'note', 'Old\nNew\nWaiting\nLater\nKeys', { saves: false });

  server.state = backup;
  await takeSnapshot(store, server);
  assert.equal(await textHere(store, 'note'), 'Old\nNew\nWaiting\nLater\nKeys');
  await push(store, server);
  await sendWords(store, server);
  assert.equal(server.text('note'), 'Old\nNew\nWaiting\nLater\nKeys');
  assert.equal(
    (await store.pending(...place)).length,
    0,
    'the server took every save',
  );
});

await test('a save after the snapshot builds on a version that the server knows', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  await type(store, 'note', 'Old\nNew\nMore\n');
  await push(store, server);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server, true), 1);
  await type(store, 'note', 'Old\nNew\nMore\nEnd\n');
  await push(store, server);
  assert.equal(server.text('note'), 'Old\nNew\nMore\nEnd\n');
});

await test('a new name that the server lost goes back', async (t) => {
  const { server, store, backup } = await synced(t);
  await store.moveFiles(...place, [{ fileId: 'note', toPath: 'Named.md' }]);
  await push(store, server);
  await takeSnapshot(store, server);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server), 1);
  await sendWords(store, server);
  assert.equal(server.state.notes.get('note')?.path, 'Named.md');
});

await test('words that another client wrote after the restore stay', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  await takeSnapshot(store, server);

  server.state = backup;
  server.minute = 100;
  server.write('note', 'First\nOld\n', 'Moved.md');
  assert.equal(await takeSnapshot(store, server), 1);
  await sendWords(store, server);
  assert.equal(server.text('note'), 'First\nOld\nNew\n');
  assert.equal(server.state.notes.get('note')?.path, 'Moved.md');
});

await test('two devices send the same words back with no double text', async (t) => {
  const { server, store, backup } = await synced(t);
  const other = await openDevice(t);
  await type(store, 'note', 'Old\nNew\n');
  await type(store, 'fresh', 'A new note\n');
  await push(store, server);
  await takeSnapshot(store, server);
  await takeSnapshot(other, server);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server), 2);
  assert.equal(await sendWords(store, server), 2);
  assert.equal(await takeSnapshot(other, server), 0);
  assert.equal(await sendWords(other, server), 0);
  assert.equal(server.text('note'), 'Old\nNew\n');
  assert.equal(server.text('fresh'), 'A new note\n');
});

await test('a snapshot of a server that lost nothing sends nothing', async (t) => {
  const { server, store } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  assert.equal(await takeSnapshot(store, server), 0);
  assert.equal(await sendWords(store, server), 0);
});

await test('a device asks for each accepted save that the feed did not bring', async (t) => {
  let now = Date.UTC(2026, 9, 3, 13);
  const { server, store, backup } = await synced(t, () => now);
  const cursor = await store.readCursor(...place);
  assert.ok(cursor);
  const readToEnd = (at: number) =>
    store.applyRemoteChanges(
      ...place,
      [],
      cursor,
      cursor,
      undefined,
      [],
      new Date(at).toISOString(),
    );
  await readToEnd(now);
  assert.deepEqual(await store.savesToCheck(...place), []);
  now += 60_000;
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  const saves = await store.savesToCheck(...place);
  assert.deepEqual(
    saves.map(({ fileId, revisionId }) => [
      fileId,
      server.state.known.has(revisionId),
    ]),
    [['note', true]],
  );
  // A read that started before the answer can miss the save.
  await readToEnd(now - 1);
  assert.deepEqual(await store.savesToCheck(...place), saves);
  await readToEnd(now + 1);
  assert.deepEqual(await store.savesToCheck(...place), []);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server, true), 1);
});

await test('a note that was deleted for good goes away', async (t) => {
  const { server, store } = await synced(t);
  server.state = {
    cursor: 9,
    notes: new Map(),
    known: new Set(),
    purged: new Set(['note']),
  };
  assert.equal(await takeSnapshot(store, server), 0);
  assert.equal(await textHere(store, 'note'), null);
  assert.equal(await sendWords(store, server), 0);
});

await test('a note that the person opens during the first snapshot is not lost', async (t) => {
  const { server, store } = await synced(t);
  const early = server.state;
  server.write('note', 'Old\nNew\n');
  await takeSnapshot(store, server);
  // The older snapshot of the first start comes to its end after the open.
  server.state = { ...early, known: server.state.known };
  assert.equal(await takeSnapshot(store, server), 0);
  assert.equal(await sendWords(store, server), 0);
});

await test('lost words go out when another note took their lost name', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  await store.moveFiles(...place, [{ fileId: 'note', toPath: 'Plan.md' }]);
  await push(store, server);
  await takeSnapshot(store, server);

  server.state = backup;
  server.write('other', 'Other\n', 'plan.md');
  assert.equal(await takeSnapshot(store, server), 1);
  assert.equal((await store.readCachedNote(...place, 'note'))?.path, 'note.md');
  await sendWords(store, server);
  assert.equal(server.text('note'), 'Old\nNew\n');
  assert.equal(server.state.notes.get('note')?.path, 'note.md');
});

await test('a false alarm keeps every note as it is', async (t) => {
  const { server, store } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  await takeSnapshot(store, server);
  const versions = server.state.cursor;
  assert.equal(await takeSnapshot(store, server, true), 0);
  assert.equal(await sendWords(store, server), 0);
  assert.equal(server.state.cursor, versions);
  assert.equal(await textHere(store, 'note'), 'Old\nNew\n');
});

await test('words go back when the app stops before it sends them', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await type(store, 'fresh', 'A new note\n');
  await push(store, server);
  await takeSnapshot(store, server);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server), 2);
  // The next start reads the server first, and it can read a snapshot again.
  assert.equal(await takeSnapshot(store, server), 0);
  assert.equal(await sendWords(store, server), 2);
  assert.equal(server.text('note'), 'Old\nNew\n');
  assert.equal(server.text('fresh'), 'A new note\n');
});

await test('two devices with their own lost words keep both', async (t) => {
  const { server, store, backup } = await synced(t);
  const other = await openDevice(t);
  await takeSnapshot(other, server);
  await type(store, 'note', 'Old\nFirst\n');
  await push(store, server);
  await takeSnapshot(store, server);
  await takeSnapshot(other, server);
  await type(other, 'note', 'Old\nFirst\nSecond\n');
  await push(other, server);
  await takeSnapshot(other, server);

  // The first device never read the words of the second one.
  server.state = backup;
  assert.equal(await takeSnapshot(store, server), 1);
  await sendWords(store, server);
  assert.equal(server.text('note'), 'Old\nFirst\n');
  assert.equal(await takeSnapshot(other, server), 1);
  await sendWords(other, server);
  assert.equal(server.text('note'), 'Old\nFirst\nSecond\n');
});

await test('a deletion that waits goes out on the state that the server went back to', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  await takeSnapshot(store, server);
  await store.trashFiles(...place, ['note']);

  server.state = backup;
  await takeSnapshot(store, server);
  await push(store, server);
  assert.equal(server.state.notes.get('note')?.deleted, true);
  assert.equal(await sendWords(store, server), 0);
});

await test('a return from Trash that waits goes out with its words', async (t) => {
  const { server, store, backup } = await synced(t);
  await store.trashFiles(...place, ['note']);
  await push(store, server);
  await store.restoreFile(...place, 'note');
  await type(store, 'note', 'Old\nNew\n');

  server.state = backup;
  await takeSnapshot(store, server);
  await push(store, server);
  assert.equal(server.text('note'), 'Old\nNew\n');
});

await test('a server that went on after the restore gets the lost words', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'note', 'Old\nNew\n');
  await push(store, server);
  await takeSnapshot(store, server);

  server.state = backup;
  for (const text of ['One\n', 'Two\n', 'Three\n']) server.write('other', text);
  // The cursor passed the device, so only the lost version shows the loss.
  assert.equal(await takeSnapshot(store, server), 1);
  await sendWords(store, server);
  assert.equal(server.text('note'), 'Old\nNew\n');
  assert.equal(await textHere(store, 'other'), 'Three\n');
});

await test('a version that an open editor makes on a lost version goes out', async (t) => {
  const { server, store, backup } = await synced(t);
  await type(store, 'note', 'Old\nLost\n');
  await push(store, server);
  await takeSnapshot(store, server);
  const open = await store.readCachedNote(...place, 'note');
  assert.ok(open?.document && open.baseRevisionId !== null);

  server.state = backup;
  assert.equal(await takeSnapshot(store, server), 1);
  // The editor did not hear of the snapshot yet.
  await type(store, 'note', 'Old\nLost\nMore\n', { saves: false });
  const late = await store.checkpoint(
    {
      accountId: 'me',
      workspaceId: 'area',
      workingCopyId: 'late',
      fileId: 'note',
      baseRevisionId: open.baseRevisionId,
      text: 'Old\nLost\nMore\n',
      path: open.path,
      deleted: false,
      sequence: open.sequence + 1,
    },
    null,
    { kind: 'document', epoch: 1 },
  );
  assert.ok(late);
  const follow = () => store.followServedHead(...place, late.input.mutationId);
  assert.equal(await follow(), true);
  await push(store, server);
  assert.equal(server.text('note'), 'Old\nLost\nMore\n');
  assert.equal(await sendWords(store, server), 0);
  assert.equal(await follow(), false);
});

await test('a save on the version of the server or on a save that waits stays', async (t) => {
  const { store } = await synced(t);
  await type(store, 'note', 'Old\nOne\n');
  await type(store, 'note', 'Old\nOne\nTwo\n');
  const saves = await store.pending(...place);
  assert.equal(saves.length, 2);
  for (const { input } of saves)
    assert.equal(
      await store.followServedHead(...place, input.mutationId),
      false,
    );
  assert.deepEqual(await store.pending(...place), saves);
});

await test('a note in Trash that another device gives back gets the words of this device', async (t) => {
  const { server, store, backup } = await synced(t);
  const other = await openDevice(t);
  await type(store, 'fresh', 'One\n');
  await push(store, server);
  await takeSnapshot(store, server);
  await takeSnapshot(other, server);
  await type(store, 'fresh', 'One\nTwo\n');
  await push(store, server);
  await takeSnapshot(store, server);
  await store.trashFiles(...place, ['fresh']);
  await push(store, server);

  server.state = backup;
  await takeSnapshot(store, server);
  assert.equal(await sendWords(store, server), 0);
  assert.equal(await takeSnapshot(other, server), 1);
  await sendWords(other, server);
  const note = server.state.notes.get('fresh');
  assert.ok(note);
  assert.equal(readDocumentText(note.document), 'One\n');

  const cursor = await store.readCursor(...place);
  assert.ok(cursor !== null);
  await store.applyRemoteChanges(
    ...place,
    [
      {
        purgedFileId: null,
        cursor: String(server.state.cursor),
        file: {
          fileId: 'fresh',
          revisionId: note.revisionId,
          path: note.path,
          fileKind: 'note',
          deleted: false,
          digest: await contentDigest('One\n'),
          text: null,
          document: {
            kind: 'update',
            bytes: note.document,
            epoch: 1,
            stateVector: documentStateVector(note.document),
          },
        },
      },
    ],
    String(server.state.cursor),
    cursor,
  );
  assert.equal(await textHere(store, 'fresh'), 'One\nTwo\n');
  await type(store, 'fresh', 'One\nTwo\nThree\n');
  await push(store, server);
  assert.equal(server.text('fresh'), 'One\nTwo\nThree\n');
});

await test('a note that the server has live again keeps no name of its time in Trash', async (t) => {
  const { server, store, backup } = await synced(t);
  await store.trashFiles(...place, ['note']);
  await push(store, server);
  const [trashed] = await store.listAcceptedFiles(...place);
  assert.equal(trashed?.trashPath, 'note.md');
  await store.restoreFile(...place, 'note');

  server.state = backup;
  await takeSnapshot(store, server);
  const [file] = await store.listAcceptedFiles(...place);
  assert.equal(file?.deleted, false);
  assert.equal(file.trashPath, undefined);
});

await test('a note in Trash that the server still knows keeps its state', async (t) => {
  const { server, store } = await synced(t);
  await store.trashFiles(...place, ['note']);
  await push(store, server);
  await takeSnapshot(store, server, true);
  const note = server.state.notes.get('note');
  assert.ok(note);
  server.state = {
    ...server.state,
    notes: new Map([['note', { ...note, deleted: false }]]),
  };
  await takeSnapshot(store, server);
  assert.equal(await textHere(store, 'note'), 'Old\n');
  assert.deepEqual(await store.waitingWords(...place), []);
});
