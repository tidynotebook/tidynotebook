import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from '@tidynotebook/storage-browser';
import type { Writable } from 'type-fest';
import { mergeDocumentUpdates, openBoundNote } from '@tidynotebook/editor';
import {
  LocalStorageError,
  type Draft,
  type FileSaveSnapshot,
  type LocalChange,
  type NoteDocument,
  type QueueEntry,
} from '@tidynotebook/sync';
import { whileNoteIsClosed } from '../../lib/open-note-lock.ts';
import { createTypedNames } from '../../lib/typed-names.ts';
import { closedNotesEnd } from './closing-notes.ts';
import type { SessionDocument } from './note-document.ts';
import { createNoteSession, type NoteSessionInput } from './note-session.ts';
import { blocksInput, type EditorStore } from './open-note.ts';
import { createScreenNote, type ScreenBoundNote } from './screen-note.ts';

const saved: FileSaveSnapshot = {
  fileId: 'note',
  path: 'Work/Plan.md',
  deleted: false,
  latestDraftSequence: null,
  latestMutationId: null,
  queueState: null,
  acceptedHeadRevisionId: 'head',
  localHeadRevisionId: 'head',
  awaitsRestore: false,
  hasUncheckpointedDraft: false,
};
const change: LocalChange = {
  accountId: 'me',
  workspaceId: 'area',
  fileId: 'note',
  kind: 'file',
};

interface Bound extends SessionDocument, ScreenBoundNote<Bound> {}

const entryOf = (mutationId: string): QueueEntry => ({
  accountId: 'me',
  input: {
    workspaceId: 'area',
    mutationId,
    deviceId: 'device',
    expectedHeads: {},
    revisions: [],
  },
  state: 'pending',
  digest: null,
  errorCode: null,
});

/** The work of a note that starts with this text. */
function workOf(text: string): Uint8Array {
  const note = openBoundNote(null, text);
  note.release();
  return note.work();
}

const draftOf = (text: string, sequence: number): Draft => ({
  accountId: 'me',
  workspaceId: 'area',
  workingCopyId: 'copy',
  fileId: 'note',
  baseRevisionId: 'head',
  text,
  path: 'Work/Plan.md',
  deleted: false,
  sequence,
});

/** The document that each editor of these tests has. */
const wholeWork = { epoch: 1, bytes: new Uint8Array([2]) };

/** Lets every settled promise run its handlers. */
const settle = () => new Promise<void>((done) => setImmediate(done));

/** A clock that runs the timers of a test in the order of their time. */
function createClock() {
  let now = 0;
  let next = 0;
  const waiting = new Map<number, { at: number; run: () => void }>();
  return {
    timers: {
      now: () => now,
      defer: (run: () => void, delayMs: number): number => {
        next += 1;
        waiting.set(next, { at: now + delayMs, run });
        return next;
      },
      cancel: (token: number): void => {
        waiting.delete(token);
      },
    },
    pass: async (ms: number): Promise<void> => {
      const end = now + ms;
      for (;;) {
        const due = [...waiting]
          .filter(([, timer]) => timer.at <= end)
          .sort(([, a], [, b]) => a.at - b.at)[0];
        if (due === undefined) break;
        waiting.delete(due[0]);
        now = due[1].at;
        due[1].run();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

function tabStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    size: () => items.size,
  };
}

/** One open note over a store that logs its writes. */
function openNote({
  store: storeChange = {},
  bound: boundChange = {},
  input = {},
  snapshot = saved,
  text = 'Text',
  path = 'Work/Plan.md',
  tab = tabStorage(),
}: {
  readonly store?: Partial<EditorStore>;
  readonly bound?: Partial<Bound>;
  readonly input?: Partial<NoteSessionInput>;
  readonly snapshot?: FileSaveSnapshot;
  readonly text?: string;
  readonly path?: string;
  /** The storage of the browser tab, which outlives the page. */
  readonly tab?: ReturnType<typeof tabStorage>;
} = {}) {
  const log: string[] = [];
  const versions: Draft[] = [];
  const drafts: Draft[] = [];
  const clock = createClock();
  const held: {
    snapshot: FileSaveSnapshot;
    document: NoteDocument | null;
    unversioned: boolean;
    draft: Draft | null;
    listeners: number;
  } = {
    snapshot,
    document: null,
    unversioned: true,
    draft: null,
    listeners: 0,
  };
  const page = {
    reloadBlocked: false,
    replaced: 0,
    state: '',
    accepted: false,
  };
  let typedWork = 0;
  let released = false;
  // A released document answers only its work.
  const whileOpen = (bytes: number[]) => {
    if (released) throw new Error('The document session has ended.');
    return new Uint8Array(bytes);
  };
  let heard: (change: LocalChange) => void = () => {};
  const bound: Bound = {
    startWork: null,
    onLocalWork: () => () => {},
    takeLocalWork: () => {
      if (typedWork === 0) return null;
      typedWork = 0;
      return new Uint8Array([1]);
    },
    work: () => new Uint8Array([2]),
    stateVector: () => whileOpen([3]),
    join: () => log.push('join'),
    release: () => {
      typedWork = 0;
      released = true;
      log.push('release');
    },
    reopen: () => {
      released = false;
      return bound;
    },
    ...boundChange,
  };
  const store: EditorStore = {
    appendNoteWork: async () => void log.push('append'),
    keepNoteWork: async () => void log.push('keep'),
    keepNoteName: ({ path }) => {
      log.push(`keep name ${path}`);
      return () => log.push(`drop name ${path}`);
    },
    mergeNoteWork: async (_account, _area, _file, epoch, bytes) => ({
      bytes,
      epoch,
    }),
    saveDraft: async (draft) => {
      log.push(`draft ${draft.text}`);
      held.draft = draft;
      drafts.push(draft);
      held.snapshot = { ...held.snapshot, path: draft.path };
    },
    checkpoint: async (draft) => {
      log.push(`version ${draft.text}`);
      versions.push(draft);
      return null;
    },
    listCheckpoints: async () => [],
    readCachedNote: async () => ({
      fileId: 'note',
      path: 'Work/Plan.md',
      text: 'Text',
      deleted: false,
      sequence: 0,
      baseRevisionId: 'head',
      stale: false,
      acceptedText: null,
      acceptedPath: 'Work/Plan.md',
      acceptedRevisionId: 'head',
      document: null,
      unversioned: held.unversioned,
    }),
    readFileSaveSnapshot: async () => held.snapshot,
    readNoteDocument: async () => held.document,
    subscribe: (listener) => {
      heard = listener;
      held.listeners += 1;
      return () => {
        held.listeners -= 1;
      };
    },
    trashFiles: async () => [],
    dropDraft: async (_account, _area, copy) => void log.push(`drop ${copy}`),
    readDraft: async () => held.draft,
    ...storeChange,
  };
  const latest: Writable<NoteSessionInput> = {
    store,
    accountId: 'me',
    workspaceId: 'area',
    fileId: 'note',
    workingCopyId: 'copy',
    openedSequence: 0,
    openedDraft: false,
    openedStored: true,
    openedUnversioned: false,
    readOnly: false,
    notesInUse: () => [
      { fileId: 'note', path: 'Work/Plan.md' },
      { fileId: 'other', path: 'Work/Taken.md' },
    ],
    dailyLayout: null,
    onQueued: () => {},
    onReplaced: () => {
      page.replaced += 1;
    },
    scanAttachments: () => {},
    announceText: () => {},
    ...input,
  };
  const session = createNoteSession({
    latest: () => latest,
    opened: {
      text,
      path,
      document: null,
      baseRevisionId: 'opened',
    },
    screen: createScreenNote(() => bound),
    accepted: { set: (accepted) => void (page.accepted = accepted) },
    show: {
      showState: (state) => {
        page.state = state;
      },
      publish: () => {},
      guardReload: (blocked) => {
        page.reloadBlocked = blocked;
      },
    },
    timers: clock.timers,
    frame: () => () => {},
    typedNames: createTypedNames(() => tab),
  });
  session.facts.mount();
  const leave = session.open();
  return {
    session,
    latest,
    log,
    versions,
    drafts,
    held,
    page,
    clock,
    leave,
    tab,
    tell: async (
      kind: LocalChange['kind'],
      more: Pick<LocalChange, 'isRestored'> = {},
    ) => {
      heard({ ...change, kind, ...more });
      await settle();
    },
    type: (text: string) => {
      typedWork += 1;
      session.typed(() => text);
    },
  };
}

await test('a pause writes the draft, and a longer pause creates one version', async () => {
  const { type, clock, log, page, versions } = openNote();
  type('Text a');
  type('Text ab');
  assert.equal(page.reloadBlocked, true);
  await clock.pass(120);
  assert.deepEqual(log, ['append', 'draft Text ab']);
  assert.equal(page.reloadBlocked, false);
  await clock.pass(2500);
  assert.deepEqual(log.slice(2), ['version Text ab']);
  assert.equal(versions[0]?.baseRevisionId, 'opened');
  await clock.pass(10_000);
  assert.equal(versions.length, 1);
});

await test('versions go on when the store gives a note with a used name a free one', async () => {
  const { session, type, clock, held, tell, versions } = openNote({
    input: { notesInUse: () => [{ fileId: 'other', path: 'Work/Plan.md' }] },
  });
  session.reads.mount();
  type('Text a');
  await clock.pass(10_000);
  assert.deepEqual(versions, []);
  held.snapshot = { ...held.snapshot, path: 'Work/Plan 2.md' };
  await tell('file');
  await clock.pass(2500);
  assert.deepEqual(
    versions.map(({ path, text }) => [path, text]),
    [['Work/Plan 2.md', 'Text a']],
  );
});

/** Types one more letter each 100 ms and never pauses. */
async function typeWithNoPause(
  { type, clock }: Pick<ReturnType<typeof openNote>, 'type' | 'clock'>,
  start: string,
  ms: number,
): Promise<void> {
  for (let at = 100; at <= ms; at += 100) {
    type(`${start}${'a'.repeat(at / 100)}`);
    await clock.pass(100);
  }
}

await test('typing with no pause gets a version each ten seconds', async () => {
  const opened = openNote();
  const lengths = (): number[] =>
    opened.versions.map(({ text }) => text.length);
  await typeWithNoPause(opened, '', 9900);
  assert.deepEqual(lengths(), []);
  await typeWithNoPause(opened, '', 25_000);
  assert.equal(lengths().length, 3);
  await opened.clock.pass(2500);
  assert.equal(lengths().length, 4);
  assert.equal(lengths().at(-1), 250);
  await opened.clock.pass(60_000);
  assert.equal(lengths().length, 4);
});

await test('short pauses give no more versions than before', async () => {
  const opened = openNote();
  for (let burst = 1; burst <= 5; burst += 1) {
    await typeWithNoPause(opened, 'Text ', 3000);
    await opened.clock.pass(2500);
    assert.equal(opened.versions.length, burst);
  }
});

for (const keyAfter of [true, false])
  await test(`a heading gives the name at the pause and not during the typing, with a later key: ${keyAfter}`, async () => {
    const { session, type, clock, versions } = openNote({
      input: { notesInUse: () => [] },
    });
    session.name.adopt('Work/New note.md');
    for (let at = 0; at < 99; at += 1) {
      type(`# Plan ${'a'.repeat(at + 1)}`);
      await clock.pass(100);
    }
    type('# Plan b');
    await clock.pass(100);
    assert.deepEqual(
      versions.map(({ path }) => path),
      ['Work/New note.md'],
    );
    if (keyAfter) type('# Plan bc');
    await clock.pass(2500);
    assert.deepEqual(
      versions.map(({ path }) => path),
      ['Work/New note.md', `Work/Plan ${keyAfter ? 'bc' : 'b'}.md`],
    );
    await clock.pass(60_000);
    assert.equal(versions.length, 2);
  });

await test('typing with no pause gets no version in Trash or without the right to write', async () => {
  const reader = openNote({ input: { readOnly: true } });
  await typeWithNoPause(reader, 'Text ', 12_000);
  assert.deepEqual(reader.versions, []);
  const trashed = openNote();
  await typeWithNoPause(trashed, 'Text ', 5000);
  await trashed.session.trash();
  await trashed.clock.pass(60_000);
  assert.deepEqual(trashed.versions, []);
});

await test('work of another person during a version writes the draft after its end', async () => {
  const { promise: stored, resolve: store } = Promise.withResolvers<void>();
  const { session, type, clock, log } = openNote({
    store: {
      checkpoint: async ({ text }) => {
        await stored;
        log.push(`version ${text}`);
        return null;
      },
    },
  });
  type('Text a');
  await clock.pass(2500);
  log.length = 0;
  session.received(() => 'Live Text a');
  await clock.pass(3000);
  assert.deepEqual(log, []);
  store();
  await clock.pass(1000);
  assert.deepEqual(log, ['version Text a', 'draft Live Text a']);
  session.received(() => 'More Live Text a');
  await settle();
  assert.equal(log.at(-1), 'draft More Live Text a');
});

await test('a save on demand ends after the version of the last keys', async () => {
  const { promise: stored, resolve: store } = Promise.withResolvers<void>();
  const texts: string[] = [];
  const { session, type, clock } = openNote({
    store: {
      checkpoint: async ({ text }) => {
        await stored;
        texts.push(text);
        return null;
      },
    },
  });
  type('Text a');
  const saved = session.save().then(() => texts.length);
  await settle();
  assert.deepEqual(texts, []);
  store();
  assert.equal(await saved, 1);
  assert.equal(session.facts.unwritten(), false);
  assert.deepEqual(texts, ['Text a']);
  await clock.pass(10_000);
  assert.equal(texts.length, 1);
});

await test('a save on demand ends after the draft of a note that gets no version', async () => {
  for (const input of [
    { readOnly: true },
    { notesInUse: () => [{ fileId: 'other', path: 'Work/Plan.md' }] },
  ]) {
    const texts: string[] = [];
    const { session, type, versions } = openNote({
      input,
      store: {
        saveDraft: async ({ text }) => {
          await new Promise((done) => setTimeout(done, 20));
          texts.push(text);
        },
      },
    });
    type('Text a');
    await session.save();
    assert.equal(session.facts.unwritten(), false);
    assert.deepEqual(versions, []);
    assert.equal(texts.at(-1), 'Text a');
  }
});

await test('a save on demand writes the draft that a full device refused before', async () => {
  let isFull = true;
  const { session, type, clock, versions } = openNote({
    input: { notesInUse: () => [{ fileId: 'other', path: 'Work/Plan.md' }] },
    store: {
      saveDraft: async () => {
        if (isFull) throw new LocalStorageError('quota', 'Full.');
      },
    },
  });
  type('Text a');
  await clock.pass(10_000);
  assert.equal(session.facts.unwritten(), true);
  isFull = false;
  await session.save();
  assert.equal(session.facts.unwritten(), false);
  assert.deepEqual(versions, []);
});

await test('a save on demand tells that a full device did not take the words', async () => {
  let isFull = true;
  const whenFree = async (): Promise<void> => {
    if (isFull) throw new LocalStorageError('quota', 'Full.');
  };
  const { session, type } = openNote({
    store: {
      appendNoteWork: whenFree,
      saveDraft: whenFree,
      checkpoint: async () => {
        await whenFree();
        return null;
      },
    },
  });
  await session.save();
  assert.equal(session.unwritten(), false);
  type('Text a');
  await session.save();
  assert.equal(session.unwritten(), true);
  isFull = false;
  await session.save();
  assert.equal(session.unwritten(), false);
});

await test('words that only the draft holds are unwritten until a version holds them', async () => {
  let isFull = true;
  const whenFree = async (): Promise<void> => {
    if (isFull) throw new LocalStorageError('quota', 'Full.');
  };
  const { session, type, versions } = openNote({
    store: {
      appendNoteWork: whenFree,
      mergeNoteWork: async (_account, _area, _file, epoch, bytes) => {
        await whenFree();
        return { bytes, epoch };
      },
    },
  });
  type('Text a');
  await session.save();
  assert.equal(session.facts.unwritten(), false);
  assert.equal(session.unwritten(), true);
  isFull = false;
  await session.save();
  assert.equal(session.unwritten(), false);
  assert.deepEqual(
    versions.map((version) => version.text),
    ['Text a'],
  );
  // The version still holds the words when the store lacks its document.
  session.work.storeLacksWork();
  assert.equal(session.unwritten(), false);
});

await test('leaving the note writes the work before the document closes', async () => {
  const { type, leave, log, session } = openNote();
  type('Text a');
  leave();
  assert.equal(log[0], 'release');
  await settle();
  assert.deepEqual(log.slice(1).sort(), [
    'append',
    'draft Text a',
    'version Text a',
  ]);
  await assert.rejects(session.keepDraftForHandoff());
});

await test('a version that fails after the note closed leaves a draft that states its document', async () => {
  const drafts: Draft[] = [];
  const { type, leave } = openNote({
    store: {
      checkpoint: () => Promise.reject(new LocalStorageError('quota', 'full')),
      saveDraft: async (draft) => void drafts.push(draft),
    },
  });
  type('Text a');
  leave();
  await settle();
  assert.equal(drafts.at(-1)?.text, 'Text a');
  assert.deepEqual(drafts.at(-1)?.documentVector, new Uint8Array([3]));
});

await test('a version that waits when the note closes writes the last keys', async () => {
  const merged = Promise.withResolvers<void>();
  let appends = 0;
  const { type, leave, log, session } = openNote({
    store: {
      appendNoteWork: async () => {
        appends += 1;
        if (appends === 1) throw new LocalStorageError('quota', 'full');
        log.push('append');
      },
      mergeNoteWork: async (_account, _area, _file, epoch, bytes) => {
        await merged.promise;
        return { bytes, epoch };
      },
    },
  });
  type('Text a');
  await session.work.flush();
  // This version writes the whole document first, without the next key.
  void session.versions.checkpoint();
  await settle();
  type('Text ab');
  leave();
  await settle();
  merged.resolve();
  await settle();
  assert.ok(log.indexOf('append') > log.indexOf('release'));
  assert.equal(log.at(-1), 'version Text ab');
});

await test('a version after the close writes the whole document when a write failed', async () => {
  const merged = Promise.withResolvers<void>();
  const merges: Uint8Array[] = [];
  const { type, leave, versions, session } = openNote({
    store: {
      appendNoteWork: () =>
        Promise.reject(new LocalStorageError('quota', 'full')),
      mergeNoteWork: async (_account, _area, _file, epoch, bytes) => {
        merges.push(bytes);
        if (merges.length === 1) await merged.promise;
        return { bytes, epoch };
      },
    },
  });
  type('Text a');
  await session.work.flush();
  void session.versions.checkpoint();
  await settle();
  type('Text ab');
  leave();
  await settle();
  merged.reject(new LocalStorageError('quota', 'full'));
  await settle();
  assert.deepEqual(merges.at(-1), new Uint8Array([2]));
  assert.equal(merges.length > 1, true);
  assert.deepEqual(
    versions.map((version) => version.text),
    ['Text ab'],
  );
});

await test('a repair whose version fails is stored as work of the person', async () => {
  const merges: (boolean | undefined)[] = [];
  const { type, session } = openNote({
    store: {
      appendNoteWork: () =>
        Promise.reject(new LocalStorageError('quota', 'full')),
      mergeNoteWork: async (_account, _area, _file, epoch, bytes, isOwn) => {
        merges.push(isOwn);
        return { bytes, epoch };
      },
      checkpoint: () => Promise.reject(new LocalStorageError('quota', 'full')),
    },
  });
  type('Text a');
  await session.work.flush();
  await session.save();
  assert.deepEqual(new Set(merges), new Set([true]));
});

/** An editor whose first write failed, with a version that repairs it. */
async function openRepair(
  store: Partial<EditorStore> = {},
  input: Partial<NoteSessionInput> = {},
) {
  const merged = Promise.withResolvers<void>();
  let appends = 0;
  const note = openNote({
    store: {
      appendNoteWork: async () => {
        appends += 1;
        if (appends === 1) throw new LocalStorageError('quota', 'full');
        note.log.push('append');
      },
      mergeNoteWork: async (_account, _area, _file, epoch, bytes) => {
        await merged.promise;
        return { bytes, epoch };
      },
      ...store,
    },
    input,
  });
  note.type('Text a');
  await note.session.work.flush();
  void note.session.versions.checkpoint();
  await settle();
  return { ...note, merged };
}

await test('the next open waits for the last version of a closed editor', async () => {
  const { type, leave, log, latest, merged } = await openRepair();
  type('Text ab');
  leave();
  const limit = Promise.withResolvers<void>();
  const opened = closedNotesEnd(latest.store, latest, () => limit.promise).then(
    () => log.push('open'),
  );
  await settle();
  assert.equal(log.includes('open'), false);
  merged.resolve();
  await opened;
  assert.deepEqual(log.slice(-2), ['version Text ab', 'open']);
});

await test('a note counts as open until the last version of its editor ends', async () => {
  const { leave, merged, session } = await openRepair(
    {},
    { fileId: 'locked', notesInUse: () => [] },
  );
  const isClosed = async (): Promise<boolean> => {
    let closed = false;
    await whileNoteIsClosed('locked', async () => {
      closed = true;
    });
    return closed;
  };
  assert.equal(await isClosed(), false);
  leave();
  await settle();
  assert.equal(await isClosed(), false);
  merged.resolve();
  await session.versions.ended();
  await settle();
  assert.equal(await isClosed(), true);
});

await test('a closed editor that is not done at the limit leaves one draft', async () => {
  const { type, leave, log, latest, merged } = await openRepair();
  type('Text ab');
  leave();
  await settle();
  log.length = 0;
  await closedNotesEnd(latest.store, latest, async () => {});
  await settle();
  assert.deepEqual(log, ['draft Text ab']);
  merged.resolve();
  await settle();
  assert.deepEqual(log, ['draft Text ab']);
});

await test('a key during a repair gets a draft with the end of the version', async () => {
  const { type, log, merged, clock } = await openRepair();
  type('Text ab');
  merged.resolve();
  await settle();
  await clock.pass(0);
  assert.equal(log.at(-1), 'draft Text ab');
});

await test('a closed editor writes nothing after the note left', async () => {
  for (const kind of ['reset', 'purge'] as const) {
    const { type, leave, log, held, merged, tell } = await openRepair();
    type('Text ab');
    leave();
    log.length = 0;
    await tell(kind);
    merged.resolve();
    await settle();
    assert.deepEqual(log, []);
    assert.equal(held.listeners, 0);
  }
});

/** An editor that closed while the store takes its version. */
async function closeDuringVersion() {
  const taken = Promise.withResolvers<QueueEntry | null>();
  const note = openNote({ store: { checkpoint: () => taken.promise } });
  note.type('Text a');
  note.leave();
  await settle();
  note.log.length = 0;
  return { ...note, taken };
}

await test('a version that ends after the note left stays, without its draft', async () => {
  const { log, held, tell, taken } = await closeDuringVersion();
  await tell('reset');
  held.draft = draftOf('Text a', 1);
  taken.resolve(entryOf('late'));
  await settle();
  // The version can hold work of another editor, which only it would send.
  assert.deepEqual(log, ['drop copy']);
});

await test('a version that waits when the note leaves repairs nothing', async () => {
  const appended = Promise.withResolvers<void>();
  let merges = 0;
  const { type, leave, log, tell, session } = openNote({
    store: {
      appendNoteWork: () => appended.promise,
      mergeNoteWork: async (_account, _area, _file, epoch, bytes) => {
        merges += 1;
        return { bytes, epoch };
      },
    },
  });
  type('Text a');
  void session.versions.checkpoint();
  await settle();
  leave();
  log.length = 0;
  await tell('reset');
  appended.reject(new LocalStorageError('quota', 'full'));
  await settle();
  assert.equal(merges, 0);
  assert.deepEqual(log, []);
});

await test('the draft of another editor stays after the note left', async () => {
  const { log, held, tell, taken } = await closeDuringVersion();
  await tell('reset');
  held.draft = draftOf('Text of another editor', 1);
  taken.resolve(null);
  await settle();
  assert.deepEqual(log, []);
});

await test('a draft that ends after the note left is removed again', async () => {
  const saved = Promise.withResolvers<void>();
  const { type, log, held, session, tell } = openNote({
    store: { saveDraft: () => saved.promise },
  });
  session.reads.mount();
  type('Text a');
  const written = session.versions.saveDraft();
  await settle();
  await tell('purge');
  held.draft = draftOf('Text a', 1);
  saved.resolve();
  await written;
  assert.deepEqual(log, ['append', 'drop copy']);
});

await test('a slow store keeps a draft that states its document', async () => {
  const { held, latest } = await closeDuringVersion();
  let waits = 0;
  const limit = async () => {
    waits += 1;
  };
  await closedNotesEnd(latest.store, latest, limit);
  assert.equal(held.draft?.text, 'Text a');
  assert.deepEqual(held.draft?.documentVector, new Uint8Array([3]));
  // An editor that gave up holds no later open.
  await closedNotesEnd(latest.store, latest, limit);
  assert.equal(waits, 1);
});

await test('an editor that gives up claims no work that the store lacks', async () => {
  const failed = await openRepair();
  failed.leave();

  // The repair ends, but the key that came during it went to no write.
  const repaired = await openRepair({
    checkpoint: () => Promise.withResolvers<null>().promise,
  });
  repaired.type('Text a');
  repaired.leave();
  repaired.merged.resolve();

  const started = Promise.withResolvers<void>();
  const starting = openNote({
    bound: { startWork: new Uint8Array([4]) },
    store: {
      mergeNoteWork: async (_account, _area, _file, epoch, bytes) => {
        await started.promise;
        return { bytes, epoch };
      },
    },
  });
  starting.type('Text a');
  starting.leave();

  for (const { held, latest } of [failed, repaired, starting]) {
    await settle();
    await closedNotesEnd(latest.store, latest, async () => {});
    assert.equal(held.draft?.text, 'Text a');
    assert.equal(held.draft.documentVector, undefined);
    assert.deepEqual(held.draft.seenVector, new Uint8Array([3]));
    assert.deepEqual(held.draft.work, wholeWork);
  }
  // The draft holds the words now, so the document must not get them too.
  started.resolve();
  await settle();
  assert.equal(starting.log.includes('append'), false);
});

await test('the next open waits for a version that waited for another one', async () => {
  const ends: (() => void)[] = [];
  const { type, leave, log, latest, session } = openNote({
    store: {
      checkpoint: () =>
        new Promise((done) => {
          ends.push(() => done(null));
        }),
    },
  });
  type('Text a');
  void session.versions.checkpoint();
  await settle();
  type('Text ab');
  leave();
  const opened = closedNotesEnd(
    latest.store,
    latest,
    () => Promise.withResolvers<void>().promise,
  ).then(() => log.push('open'));
  ends[0]?.();
  await settle();
  assert.equal(ends.length, 2);
  assert.equal(log.includes('open'), false);
  ends[1]?.();
  await opened;
});

await test('the next open waits for a draft that a closed editor writes', async () => {
  const saved = Promise.withResolvers<void>();
  const { type, leave, log, latest, session } = openNote({
    store: { saveDraft: () => saved.promise },
  });
  type('Text a');
  void session.versions.saveDraft();
  await settle();
  leave();
  const opened = closedNotesEnd(
    latest.store,
    latest,
    () => Promise.withResolvers<void>().promise,
  ).then(() => log.push('open'));
  await settle();
  assert.deepEqual(log.slice(-2), ['release', 'version Text a']);
  saved.resolve();
  await opened;
  assert.equal(log.at(-1), 'open');
});

await test('a session that opens again is no closed editor', async () => {
  const { latest, session, held } = await closeDuringVersion();
  session.open();
  await closedNotesEnd(latest.store, latest, async () => {});
  assert.equal(session.work.frozen(), false);
  assert.equal(held.listeners, 0);
});

await test('the work of two closes goes to the store as one', async () => {
  const [first, second] = [workOf('one'), workOf('two')];
  const appended: Uint8Array[] = [];
  let takes: Uint8Array[] = [];
  const merged = Promise.withResolvers<void>();
  const { type, leave, session } = openNote({
    bound: { takeLocalWork: () => takes.shift() ?? null },
    store: {
      appendNoteWork: async (_account, _area, _file, _epoch, bytes) => {
        appended.push(bytes);
        if (appended.length === 1) throw new LocalStorageError('quota', 'full');
      },
      mergeNoteWork: async (_account, _area, _file, epoch, bytes) => {
        await merged.promise;
        return { bytes, epoch };
      },
    },
  });
  takes = [new Uint8Array([1])];
  type('Text a');
  await session.work.flush();
  void session.versions.checkpoint();
  await settle();
  let close = leave;
  for (const work of [first, second]) {
    takes = [work];
    type('Text more');
    close();
    close = session.open();
  }
  merged.resolve();
  await settle();
  await session.work.flush();
  assert.deepEqual(appended.at(-1), mergeDocumentUpdates([first, second]));
});

await test('a session that opens again during a repair keeps the last keys', async () => {
  const { type, leave, log, merged, session } = await openRepair();
  type('Text ab');
  leave();
  session.open();
  merged.resolve();
  await settle();
  await session.work.flush();
  assert.equal(log.filter((entry) => entry === 'append').length, 1);
});

await test('an editor that froze while it opened writes no draft', async () => {
  const merged = Promise.withResolvers<void>();
  const drafts: Draft[] = [];
  const { session } = openNote({
    bound: { startWork: new Uint8Array([4]) },
    input: { openedDraft: true },
    store: {
      saveDraft: async (draft) => void drafts.push(draft),
      mergeNoteWork: async (_account, _area, _file, epoch, bytes) => {
        await merged.promise;
        return { bytes, epoch };
      },
    },
  });
  session.work.freeze();
  merged.resolve();
  await settle();
  assert.deepEqual(drafts, []);
});

await test('an open that writes its draft to the document states that in the draft', async () => {
  const start = { startWork: new Uint8Array([4]) };
  const drafts: Draft[] = [];
  const saveDraft = async (draft: Draft) => void drafts.push(draft);
  const opened = openNote({
    bound: start,
    input: { openedDraft: true },
    store: {
      saveDraft,
      appendNoteWork: async () => {
        assert.equal(drafts.length, 1);
      },
    },
  });
  opened.type('Text a');
  await opened.session.work.flush();
  assert.equal(drafts[0]?.text, 'Text');
  assert.deepEqual(drafts[0].documentVector, new Uint8Array([3]));

  drafts.length = 0;
  openNote({ bound: start, store: { saveDraft } });
  openNote({
    bound: start,
    input: { openedDraft: true },
    store: {
      saveDraft,
      mergeNoteWork: () =>
        Promise.reject(new LocalStorageError('quota', 'full')),
    },
  });
  await settle();
  assert.deepEqual(drafts, []);
});

for (const [kind, isLost] of [
  ['quota', true],
  ['stale', false],
] as const)
  await test(`an open whose document write fails as ${kind} states ${isLost ? 'only what its editor had' : 'its document'}`, async () => {
    const { session, type, drafts } = openNote({
      bound: { startWork: new Uint8Array([4]) },
      store: {
        mergeNoteWork: () => Promise.reject(new LocalStorageError(kind, 'No.')),
      },
    });
    await settle();
    type('Text a');
    await session.work.writeDraft(false);
    const [draft] = drafts;
    const vector = new Uint8Array([3]);
    assert.equal(draft?.text, 'Text a');
    assert.deepEqual(draft.seenVector, isLost ? vector : undefined);
    assert.deepEqual(draft.documentVector, isLost ? undefined : vector);
    assert.deepEqual(draft.work, isLost ? wholeWork : undefined);
  });

await test('text typed before the access went gets one version when it is back', async () => {
  const note = openNote();
  const { session, latest, clock, log, versions, leave, type } = note;
  type('Text a');
  await clock.pass(300);
  // The live room can refuse the note before the screen closes.
  latest.readOnly = true;
  leave();
  await settle();
  assert.equal(versions.length, 0);
  latest.readOnly = false;
  const leaveAgain = session.open();
  await clock.pass(2500);
  assert.deepEqual(
    versions.map((draft) => draft.text),
    ['Text a'],
  );
  assert.equal(log.at(-1), 'version Text a');
  await clock.pass(10_000);
  leaveAgain();
  await settle();
  session.open();
  await clock.pass(10_000);
  assert.equal(versions.length, 1);
});

await test('an editor that takes input again after it opened sends its text', async () => {
  const { session, latest, clock, versions, leave, type } = openNote();
  type('Text a');
  latest.readOnly = true;
  leave();
  session.open();
  await clock.pass(10_000);
  assert.deepEqual(versions, []);
  latest.readOnly = false;
  session.versions.resume();
  await clock.pass(2500);
  assert.equal(versions.length, 1);
});

await test('a change during a version gets one more version', async () => {
  let finish = (): void => {};
  const { type, session, versions } = openNote({
    store: {
      checkpoint: (draft) => {
        versions.push(draft);
        return new Promise((done) => {
          finish = () => done(null);
        });
      },
    },
  });
  type('Text a');
  session.versions.flush();
  await settle();
  type('Text ab');
  session.versions.flush();
  type('Text abc');
  session.versions.flush();
  finish();
  await settle();
  assert.deepEqual(
    versions.map((draft) => draft.text),
    ['Text a', 'Text abc'],
  );
});

await test('the note keeps its path until the person keeps a free name', async () => {
  const { session, held, tell, clock, versions, drafts } = openNote();
  const { name } = session;
  session.reads.mount();
  name.type('Taken');
  held.snapshot = { ...saved, path: 'Moved/Plan.md' };
  await tell('file');
  assert.equal(name.path.current, 'Work/Plan.md');
  assert.equal(session.commitName(), false);
  assert.equal(name.view.get().name, 'Taken');
  assert.notEqual(name.view.get().problem, '');

  name.revert();
  assert.deepEqual(name.view.get(), { name: 'Plan', problem: '' });
  await tell('file');
  assert.equal(name.path.current, 'Moved/Plan.md');

  name.type('Next');
  assert.equal(session.commitName(), true);
  await tell('file');
  assert.equal(name.path.current, 'Moved/Next.md');
  await clock.pass(2620);
  assert.equal(versions[0]?.path, 'Moved/Next.md');
  assert.equal(drafts[0]?.path, 'Moved/Next.md');
  assert.equal(drafts[0].knownPath, 'Moved/Plan.md');
});

for (const kind of ['draft', 'version'] as const)
  await test(`a ${kind} takes a name back while the draft before it writes`, async () => {
    const writes: Draft[] = [];
    const ends: Array<() => void> = [];
    // The store runs the writes in the order that they start.
    const write = (draft: Draft): Promise<void> => {
      writes.push(draft);
      return new Promise((done) => ends.push(done));
    };
    const { session, type, clock } = openNote({
      store: {
        saveDraft: write,
        checkpoint: (draft) => write(draft).then(() => null),
      },
    });
    const { name } = session;
    name.type('Next');
    assert.equal(session.commitName(), true);
    await clock.pass(120);
    name.type('Plan');
    assert.equal(session.commitName(), true);
    type('Text a');
    if (kind === 'version') session.versions.flush();
    else await clock.pass(120);
    await settle();
    assert.deepEqual(
      writes.map(({ path, knownPath }) => [path, knownPath]),
      [
        ['Work/Next.md', 'Work/Plan.md'],
        ['Work/Plan.md', 'Work/Next.md'],
      ],
    );
    for (const end of ends) {
      end();
      await settle();
    }
    assert.deepEqual(name.path, {
      current: 'Work/Plan.md',
      known: 'Work/Plan.md',
    });
  });

await test('a note in Trash gets no version, and a refused move lifts that', async () => {
  let refuse = false;
  const { type, session, versions } = openNote({
    store: {
      trashFiles: async () => {
        if (refuse) throw new LocalStorageError('stale', 'No row.');
        return [];
      },
    },
  });
  type('Text a');
  refuse = true;
  const refused = session.trash();
  assert.equal(await session.versions.checkpoint(), false);
  assert.equal(await refused, 'absent');
  assert.equal(await session.versions.checkpoint(), true);

  refuse = false;
  type('Text ab');
  assert.equal(await session.trash(), 'trashed');
  await session.save();
  await settle();
  assert.equal(versions.length, 1);
});

await test('a full device blocks a reload, and a stale refusal does not', async () => {
  let kind: 'quota' | 'stale' = 'stale';
  const { type, session, page, clock } = openNote({
    store: {
      checkpoint: async () => {
        throw new LocalStorageError(kind, 'Refused.');
      },
      saveDraft: async () => {
        if (kind === 'quota') throw new LocalStorageError(kind, 'Full.');
      },
    },
  });
  type('Text a');
  await clock.pass(2620);
  assert.equal(session.facts.storageError.get(), null);
  assert.equal(page.reloadBlocked, false);
  kind = 'quota';
  type('Text ab');
  await clock.pass(2620);
  assert.equal(session.facts.storageError.get(), 'quota');
  assert.equal(page.reloadBlocked, true);
  await assert.rejects(session.keepWork());
});

for (const kind of ['keepWork', 'keepDraftForHandoff'] as const) {
  await test(`${kind} gives the words of a page that stays one version`, async () => {
    const { type, session, log, versions, clock } = openNote();
    type('Text a');
    await session[kind]();
    await settle();
    assert.deepEqual(log, ['append', 'draft Text a', 'version Text a']);
    assert.equal(session.unwritten(), false);
    await clock.pass(20_000);
    await session[kind]();
    assert.equal(versions.length, 1);
    type('Text ab');
    await clock.pass(5000);
    assert.equal(versions.length, 2);
  });

  await test(`${kind} gives no version to a note in Trash or without the right to write`, async () => {
    const trashed = openNote();
    trashed.type('Text a');
    await trashed.session.trash();
    const reader = openNote({ input: { readOnly: true } });
    for (const { session, versions, clock } of [trashed, reader]) {
      const before = versions.length;
      await session[kind]().catch(() => {});
      await clock.pass(5000);
      assert.equal(versions.length, before);
    }
  });

  await test(`${kind} writes nothing after the data of the note left`, async () => {
    const { type, session, tell, log, clock } = openNote();
    session.reads.mount();
    await settle();
    type('Text a');
    await tell('reset');
    log.length = 0;
    await assert.rejects(session[kind]());
    await clock.pass(5000);
    assert.deepEqual(log, []);
  });
}

await test('a version that fails after the draft does not stop an update', async () => {
  const { type, session, drafts, page } = openNote({
    store: {
      checkpoint: () => Promise.reject(new LocalStorageError('quota', 'full')),
    },
  });
  type('Text a');
  await session.keepWork();
  assert.equal(drafts.at(-1)?.text, 'Text a');
  assert.equal(page.reloadBlocked, false);
});

await test('a new generation opens the note again only when nothing is typed', async () => {
  const quiet = openNote();
  quiet.held.document = { bytes: new Uint8Array(), epoch: 2 };
  quiet.session.reads.mount();
  await settle();
  quiet.session.reads.poll();
  await settle();
  assert.equal(quiet.page.replaced, 1);
  assert.equal(await quiet.session.versions.checkpoint(), false);

  const typed = openNote();
  typed.type('Text a');
  typed.held.document = { bytes: new Uint8Array(), epoch: 2 };
  typed.session.reads.mount();
  await settle();
  assert.equal(typed.page.replaced, 0);
  assert.equal(typed.log.includes('join'), false);
});

await test('the next version descends from the head that another device wrote', async () => {
  const { session, type, clock, versions } = openNote();
  session.reads.mount();
  await settle();
  type('Text a');
  await clock.pass(2620);
  assert.equal(versions[0]?.baseRevisionId, 'head');
});

await test('a restored note counts as accepted when the server has the restore', async () => {
  const { session, held, page, tell } = openNote({
    snapshot: { ...saved, awaitsRestore: true },
  });
  session.reads.mount();
  await settle();
  assert.equal(page.accepted, false);
  held.snapshot = saved;
  await tell('file');
  assert.equal(page.accepted, true);
});

await test('a recovered draft gets one version, and only a poll tries again', async () => {
  let tries = 0;
  const { session, tell } = openNote({
    input: { openedDraft: true },
    snapshot: { ...saved, hasUncheckpointedDraft: true },
    store: {
      checkpoint: async () => {
        tries += 1;
        throw new LocalStorageError('aborted', 'Refused.');
      },
    },
  });
  session.reads.mount();
  await settle();
  assert.equal(tries, 1);
  await tell('file');
  assert.equal(tries, 1);
  session.reads.poll();
  await settle();
  assert.equal(tries, 2);
});

await test('work that no version holds gets a version with no new key', async () => {
  // A page that ended directly after a key left work with no draft, and the
  // next open showed the note as saved while the server lacked it.
  const { session, versions, page } = openNote({
    input: { openedUnversioned: true },
  });
  session.facts.show();
  assert.equal(page.state, 'saved-local');
  session.reads.mount();
  await settle();
  assert.equal(versions.length, 1);
  assert.equal(page.state, 'saved-server');
  session.reads.poll();
  await settle();
  assert.equal(versions.length, 1);
});

for (const [unversioned, name, expected] of [
  [true, 'New note 2', ['Work/Milk.md']],
  [true, 'My list', ['Work/My list.md']],
  [false, 'New note 2', ['Work/New note 2.md']],
] as const)
  await test(`the open of ${name} takes its heading only with words of no version: ${unversioned}`, async () => {
    const { session, versions } = openNote({
      input: { openedUnversioned: unversioned, notesInUse: () => [] },
      text: '# Milk',
    });
    session.name.adopt(`Work/${name}.md`);
    await session.versions.checkpoint();
    await session.versions.checkpoint();
    assert.deepEqual(
      versions.map(({ path }) => path),
      expected,
    );
  });

await test('work that another editor put in a version gets no second one', async () => {
  const { session, versions, held, page } = openNote({
    input: { openedUnversioned: true },
  });
  held.unversioned = false;
  session.reads.mount();
  await settle();
  assert.equal(versions.length, 0);
  assert.equal(page.state, 'saved-server');
});

await test('the words of a tab that closed get a version from the open one', async () => {
  const { session, versions, held, clock, page } = openNote();
  session.reads.mount();
  session.received(() => 'Text of the other tab');
  await clock.pass(10_000);
  session.received(() => 'More text of the other tab');
  await clock.pass(14_000);
  assert.deepEqual(versions, []);
  await clock.pass(4000);
  assert.deepEqual(
    versions.map(({ text }) => text),
    ['More text of the other tab'],
  );
  assert.equal(page.state, 'saved-server');

  // The other tab, or the server, has the words already.
  held.unversioned = false;
  session.received(() => 'Words with a version');
  await clock.pass(60_000);
  assert.equal(versions.length, 1);
});

await test('a reader, and a note that closed, take no words of another tab', async () => {
  const reader = openNote({ input: { readOnly: true } });
  reader.session.received(() => 'Text of the other tab');
  await reader.clock.pass(60_000);
  assert.deepEqual(reader.versions, []);
  const closed = openNote();
  closed.session.received(() => 'Text of the other tab');
  closed.session.stopWaiting();
  await closed.clock.pass(60_000);
  assert.deepEqual(closed.versions, []);
});

await test('a key is unsaved until this device holds it', async () => {
  const { session, type, clock, page } = openNote();
  session.reads.mount();
  await settle();
  assert.equal(page.state, 'saved-server');
  type('Text a');
  assert.equal(page.state, 'unsaved');
  await clock.pass(120);
  assert.notEqual(page.state, 'unsaved');
});

await test('a reader waits for no version of the work on this device', async () => {
  const { session, versions, page } = openNote({
    input: { openedUnversioned: true, readOnly: true },
  });
  session.reads.mount();
  await settle();
  assert.equal(versions.length, 0);
  assert.equal(page.state, 'saved-server');
});

await test('an open note writes nothing after its data left the device', async () => {
  for (const kind of ['purge', 'reset'] as const) {
    const { session, type, tell, log, clock } = openNote();
    session.reads.mount();
    await settle();
    type('Text a');
    await tell(kind);
    log.length = 0;
    type('Text ab');
    await clock.pass(5000);
    session.leavePage(true);
    await settle();
    assert.deepEqual(log, [], kind);
  }
  // No later read finds work beside a document that this device does not hold.
  for (const openedStored of [true, false]) {
    const { session, type, log } = openNote({ input: { openedStored } });
    type('Text a');
    session.leavePage(true);
    assert.equal(log.includes('keep'), openedStored);
  }
});

for (const end of ['stays open', 'closes'] as const)
  await test(`an editor that did not hear of the removal yet leaves no words: ${end}`, async (t) => {
    const store = await openLocalStore('https://notes.example.test', {
      indexedDB: new IDBFactory(),
      IDBKeyRange,
    });
    t.after(() => store.close());
    const { session, type, clock, leave } = openNote({ store });
    await store.clearPrivateData('me');
    type('Text a');
    assert.equal(await session.versions.saveDraft(), false);
    if (end === 'closes') leave();
    await clock.pass(20_000);
    await session.versions.ended();
    assert.equal(await store.readDraft('me', 'area', 'copy'), null);
    assert.equal(await store.readNoteDocument('me', 'area', 'note'), null);
    assert.deepEqual(await store.pending('me', 'area'), []);
  });

await test('an editor hands its last keys to the next one after the server came back', async () => {
  const { session, latest, type, tell, log, clock } = openNote();
  session.reads.mount();
  await settle();
  type('Text a');
  log.length = 0;
  const told = tell('reset', { isRestored: true });
  assert.equal(session.work.frozen(), true);
  // The next editor reads the note after these writes.
  await closedNotesEnd(latest.store, latest);
  assert.deepEqual(
    log.filter((entry) => entry !== 'join'),
    ['append', 'draft Text a'],
  );
  await told;
  log.length = 0;
  await clock.pass(5000);
  assert.deepEqual(log, []);
});

await test('a write that a reset skipped is never stated as a write', async () => {
  const { session, type, tell, log, page, clock } = openNote();
  session.reads.mount();
  await settle();
  type('Text a');
  await tell('reset');
  await clock.pass(5000);
  assert.equal(await session.versions.saveDraft(), false);
  await assert.rejects(session.keepDraftForHandoff());
  assert.equal(log.filter((entry) => entry.startsWith('draft')).length, 0);
  assert.equal(page.state, 'unsaved');
  assert.equal(page.reloadBlocked, true);
});

await test('a frozen editor with nothing to write refuses no handoff', async () => {
  const { session, type, page } = openNote();
  type('Text a');
  await session.versions.saveForAccess();
  assert.equal(page.reloadBlocked, false);
  await session.keepDraftForHandoff();
});

await test('a frozen editor takes no input, and the next one takes it again', async () => {
  const input = ({ session }: ReturnType<typeof openNote>, readOnly = false) =>
    blocksInput({ readOnly, updating: false, frozen: session.work.frozen() });
  const old = openNote();
  old.session.reads.mount();
  await settle();
  assert.equal(input(old), false);
  let heard = 0;
  old.session.work.onFreeze(() => {
    heard += 1;
  });
  await old.tell('reset');
  assert.equal(heard, 1);
  assert.equal(input(old), true);
  const next = openNote();
  assert.equal(input(next), false);
  assert.equal(input(next, true), true);
});

await test('a page that ends copies a new name until the store took it', async () => {
  const { session, clock, log } = openNote();
  session.leavePage(true);
  assert.equal(log.includes('keep name Work/Plan.md'), false);
  session.name.type('New');
  assert.equal(session.commitName(), true);
  session.leavePage(false);
  assert.equal(log.includes('keep name Work/New.md'), true);
  assert.equal(log.includes('drop name Work/New.md'), false);
  await clock.pass(3000);
  assert.equal(log.includes('drop name Work/New.md'), true);
  log.length = 0;
  session.leavePage(true);
  assert.deepEqual(
    log.filter((entry) => entry.includes('name')),
    [],
  );
});

await test('an opened draft with only a new name gets its version at once', async () => {
  const draft = { ...draftOf('Text', 1), path: 'Work/New.md' };
  for (const readOnly of [false, true]) {
    const { session, versions } = openNote({
      snapshot: {
        ...saved,
        path: draft.path,
        latestDraftSequence: 1,
        hasUncheckpointedDraft: true,
      },
      input: { openedDraft: true, openedSequence: 1, readOnly },
    });
    session.reads.mount();
    await settle();
    assert.deepEqual(
      versions.map(({ path }) => path),
      readOnly ? [] : [draft.path],
    );
  }
});

/** The paths of these versions that are not the path of the note. */
const otherPaths = (versions: readonly Draft[]): readonly string[] =>
  versions.map(({ path }) => path).filter((path) => path !== 'Work/Plan.md');

await test('the end of the page keeps a name that the person still types', async () => {
  const { session, log } = openNote();
  session.name.type('New');
  session.endPage();
  assert.equal(log.includes('keep name Work/New.md'), true);
  assert.equal(session.name.typing(), false);
});

await test('the end of the page keeps no name that the field refuses', async () => {
  for (const words of ['', '   ', 'Taken', '..']) {
    const { session, versions, clock, tab } = openNote();
    session.name.type(words);
    session.endPage();
    session.hidePage();
    assert.equal(session.name.view.get().name, 'Plan');
    await clock.pass(5000);
    assert.equal(session.name.path.current, 'Work/Plan.md', words);
    assert.deepEqual(otherPaths(versions), [], words);
    assert.equal(tab.size(), 0);
  }
});

await test('a member who can only read names no note', async () => {
  const { session, latest, tab, drafts, clock } = openNote();
  session.name.type('New');
  latest.readOnly = true;
  session.hidePage();
  assert.equal(tab.size(), 0);
  session.endPage();
  await clock.pass(5000);
  assert.equal(session.name.path.current, 'Work/Plan.md');
  assert.deepEqual(drafts, []);
});

await test('a note that left the device takes no name at the end of the page', async () => {
  const { session, tell, log, tab } = openNote();
  session.reads.mount();
  await settle();
  session.name.type('New');
  await tell('purge');
  log.length = 0;
  session.hidePage();
  session.endPage();
  await settle();
  assert.deepEqual(log, []);
  assert.equal(tab.size(), 0);
});

await test('a change of the tab names no note, and the person types on', async () => {
  const { session, versions, clock, log, tab } = openNote();
  session.name.type('Half');
  session.hidePage();
  await clock.pass(60_000);
  assert.deepEqual(otherPaths(versions), []);
  assert.equal(
    log.some((entry) => entry.includes('name')),
    false,
  );
  session.showPage();
  assert.equal(tab.size(), 0);
  assert.equal(session.name.view.get().name, 'Half');
  session.name.type('Half a name');
  assert.equal(session.commitName(), true);
  await clock.pass(5000);
  assert.deepEqual(otherPaths(versions), ['Work/Half a name.md']);
});

await test('a page that can still stay keeps the typed name in the field', () => {
  const { session } = openNote();
  session.name.type('Half');
  session.leavePage(true);
  assert.equal(session.name.typing(), true);
  assert.equal(session.name.path.current, 'Work/Plan.md');
});

await test('the same tab keeps the name of a hidden page that the device ended', async () => {
  const first = openNote();
  first.session.name.type('New');
  first.session.hidePage();
  const other = openNote();
  assert.equal(other.session.name.path.current, 'Work/Plan.md');
  const next = openNote({ tab: first.tab });
  await next.clock.pass(5000);
  assert.equal(next.versions[0]?.path, 'Work/New.md');
  assert.equal(first.tab.size(), 0);
});

await test('a refused name of a hidden page leaves the name of the note in the field', () => {
  for (const words of ['', 'Taken']) {
    const first = openNote();
    first.session.name.type(words);
    first.session.hidePage();
    const { session } = openNote({ tab: first.tab });
    assert.deepEqual(session.name.view.get(), { name: 'Plan', problem: '' });
  }
});

await test('the name of a hidden page does not replace a newer name', async () => {
  const first = openNote();
  first.session.name.type('New');
  first.session.hidePage();
  const next = openNote({ tab: first.tab, path: 'Work/Other.md' });
  await next.clock.pass(5000);
  assert.equal(next.session.name.path.current, 'Work/Other.md');
  assert.deepEqual(next.versions, []);
  assert.equal(first.tab.size(), 0);
});

await test('a browser that blocks the storage of the tab keeps the note open', () => {
  const blocked = (): never => {
    throw new Error('blocked');
  };
  const { session } = openNote({
    tab: {
      getItem: blocked,
      setItem: blocked,
      removeItem: blocked,
      size: () => 0,
    },
  });
  session.name.type('New');
  session.hidePage();
  session.showPage();
  session.endPage();
  assert.equal(session.name.path.current, 'Work/New.md');
});
