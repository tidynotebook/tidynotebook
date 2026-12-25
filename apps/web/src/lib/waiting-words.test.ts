import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import { openBoundNote } from '@tidynotebook/editor';
import { openLocalStore, startDocument } from '@tidynotebook/storage-browser';
import { LocalStorageError, type LocalStore } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import {
  holdOpenNote,
  untilNoteCloses,
  whileNoteIsClosed,
} from './open-note-lock.ts';
import {
  findWaitingWork,
  saveWaitingWords,
  type OpenNotes,
} from './waiting-words.ts';
import type { WordsStore } from './write-waiting-words.ts';

const place = { accountId: 'me', workspaceId: 'area' } as const;
const area = ['me', 'area'] as const;
const always = (): Promise<boolean> => Promise.resolve(true);
const savedBy = (save: () => Promise<void>): OpenNotes => ({
  save,
  unwritten: () => false,
});
const noOpenNote = savedBy(() => Promise.resolve());

/** A limit that a busy machine does not reach. */
const ampleMs = 60_000;

/** A call that never answers, and the moment when it starts. */
function hang() {
  const { promise: reached, resolve } = Promise.withResolvers<void>();
  const call = (): Promise<never> => {
    resolve();
    return new Promise(() => {});
  };
  return { reached, call };
}

/** What a sign-out finds when its limit passes at the moment `reached`. */
async function foundAtLimit(
  t: TestContext,
  reached: Promise<void>,
  ...[store, at, maySend, open]: Parameters<typeof findWaitingWork>
) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const found = findWaitingWork(store, at, maySend, open, ampleMs);
  await reached;
  t.mock.timers.tick(ampleMs);
  const answer = await found;
  t.mock.timers.reset();
  return answer;
}
let device = 0;

/** A device whose page ended after the last key in each of `notes`. */
async function afterCrash(
  t: TestContext,
  notes: readonly string[],
  words = 'Text words',
) {
  device += 1;
  const prefix = `${String(device)}-`;
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
    databaseName: `device-${String(device)}`,
  });
  t.after(() => store.close());
  const served = startDocument('Text');
  const editor = openBoundNote(served, words);
  editor.release();
  const typed = editor.startWork;
  assert.ok(typed);
  for (const name of notes) {
    await store.cacheServerNote(...area, {
      fileId: prefix + name,
      path: `${name}.md`,
      kind: 'note',
      revisionId: `head-${name}`,
      digest: await contentDigest('Text'),
      text: 'Text',
      document: served,
      epoch: 1,
    });
    await store.appendNoteWork(...area, prefix + name, 1, typed, 'closed page');
  }
  return {
    store,
    served,
    id: (name: string) => prefix + name,
    run: () => saveWaitingWords(store, place, always),
    /** Brings a version of another device that has no document work. */
    change: async (name: string, path: string, text: string) => {
      const file = {
        fileId: prefix + name,
        path,
        fileKind: 'note' as const,
        deleted: false,
        revisionId: 'other',
        digest: await contentDigest(text),
        text,
        document: null,
      };
      const from = await store.readCursor(...area);
      const changes = [{ file, purgedFileId: null }];
      assert.ok(await store.applyRemoteChanges(...area, changes, '1', from));
    },
    /** The name and the text of each save that waits for the server. */
    saves: async () => {
      const found: [string, string | null][] = [];
      for (const { input } of await store.pending(...area))
        for (const { id, path } of input.revisions)
          found.push([path, await store.readRevisionText(...area, id)]);
      return found;
    },
  };
}

await test('a start saves the words of a closed note one time', async (t) => {
  const { store, id, run, saves } = await afterCrash(t, ['Plan']);
  await run();
  assert.deepEqual(await saves(), [['Plan.md', 'Text words']]);
  await run();
  assert.equal((await saves()).length, 1);
  const opened = await store.readCachedNote(...area, id('Plan'));
  assert.deepEqual(
    [opened?.text, opened?.stale, opened?.unversioned],
    ['Text words', false, false],
  );
});

await test('a start gives the name of the heading only to a new note', async (t) => {
  const words = '# Milk\n\nText';
  const notes = ['New note', 'New note 9', 'My list', 'Milk 2'];
  const { run, saves } = await afterCrash(t, notes, words);
  await run();
  const saved = await saves();
  assert.deepEqual(saved.map(([path]) => path).sort(), [
    'Milk 2.md',
    'Milk 3.md',
    'Milk.md',
    'My list.md',
  ]);
});

await test('a new note with no heading keeps its name at a start', async (t) => {
  const { run, saves } = await afterCrash(t, ['New note 9']);
  await run();
  assert.deepEqual(await saves(), [['New note 9.md', 'Text words']]);
});

await test('two jobs at the same time write one save', async (t) => {
  const { run, saves } = await afterCrash(t, ['Plan']);
  await Promise.all([run(), run()]);
  assert.equal((await saves()).length, 1);
});

await test('a note that an editor has open keeps its words until it closes', async (t) => {
  const { id, run, saves } = await afterCrash(t, ['Open', 'Plan']);
  const closeFirst = holdOpenNote(id('Open'));
  const closeSecond = holdOpenNote(id('Open'));
  await run();
  assert.deepEqual(await saves(), [['Plan.md', 'Text words']]);
  closeFirst();
  await run();
  assert.equal((await saves()).length, 1);
  closeSecond();
  await run();
  assert.equal((await saves()).length, 2);
});

await test('a browser with no locks runs nothing', async () => {
  let ran = false;
  const run = () => {
    ran = true;
    return Promise.resolve();
  };
  await whileNoteIsClosed('note', run, null);
  assert.equal(ran, false);
  holdOpenNote('note', null)();
});

await test('a tab that lost the right to write stops before the next note', async (t) => {
  const { store, saves } = await afterCrash(t, ['One', 'Two']);
  let asked = 0;
  const first = () => Promise.resolve((asked += 1) === 1);
  await saveWaitingWords(store, place, first);
  assert.equal((await saves()).length, 1);
  await saveWaitingWords(store, place, always);
  assert.equal((await saves()).length, 2);
});

await test('each of many notes is found one time', async (t) => {
  const names = Array.from({ length: 51 }, (_, index) => `Note ${index}`);
  const { store, id } = await afterCrash(t, names);
  const found = await store.waitingWords(...area);
  assert.deepEqual(
    found.map(({ fileId }) => fileId).sort(),
    names.map(id).sort(),
  );
});

await test('one start saves 20 notes at most', async (t) => {
  const names = Array.from({ length: 21 }, (_, at) => `Note ${String(at)}`);
  const { run, saves } = await afterCrash(t, names);
  const { end, left } = await run();
  assert.deepEqual([end, left.length], ['more', 1]);
  assert.equal((await saves()).length, 20);
  assert.equal((await run()).end, 'done');
  assert.equal((await saves()).length, 21);
});

await test('words that a server lost go out also under the name of another note', async (t) => {
  const { store, id, run, saves } = await afterCrash(t, ['Plan', 'Other']);
  // The rename of the other note waits, or the server refused it.
  await store.moveFiles(...area, [{ fileId: id('Other'), toPath: 'Plan.md' }]);
  const before = (await saves()).length;
  await run();
  assert.equal((await saves()).length, before);
  await saveWaitingWords(store, place, always, { fileIds: [id('Plan')] });
  assert.deepEqual((await saves()).slice(before), [['Plan.md', 'Text words']]);
});

await test('a run of returned words names the open notes, and reads only the notes that are left', async (t) => {
  const names = Array.from({ length: 22 }, (_, at) => `Note ${String(at)}`);
  const { store, id, saves } = await afterCrash(t, names);
  const close = holdOpenNote(id('Note 0'));
  let reads = 0;
  const counted: WordsStore = {
    ...store,
    waitingWords: (accountId, workspaceId, fileId) => {
      if (fileId === undefined) reads += 1;
      return store.waitingWords(accountId, workspaceId, fileId);
    },
    listHeldPaths: () => assert.fail('A return needs no names.'),
  };
  const first = await saveWaitingWords(counted, place, always, {});
  assert.deepEqual(
    [first.end, first.left.length, first.open],
    ['more', 1, [id('Note 0')]],
  );
  const fileIds = [...first.left, ...first.open];
  const second = await saveWaitingWords(counted, place, always, { fileIds });
  assert.deepEqual([second.end, second.open], ['done', [id('Note 0')]]);
  assert.equal((await saves()).length, 21);
  const { signal } = new AbortController();
  const closes = untilNoteCloses(id('Note 0'), signal);
  close();
  assert.equal(await closes, true);
  await saveWaitingWords(counted, place, always, { fileIds: second.open });
  assert.equal((await saves()).length, 22);
  assert.equal(reads, 1);
});

await test('a save after a rename on another device has the new name', async (t) => {
  const { change, run, saves } = await afterCrash(t, ['Plan']);
  await change('Plan', 'Renamed.md', 'Text');
  await run();
  assert.deepEqual(await saves(), [['Renamed.md', 'Text words']]);
});

for (const [name, path, text, expected] of [
  ['with words outside the document', 'Plan.md', 'Other words', []],
  ['with the name of another note', 'Taken.md', 'Text words', []],
  ['with a new name', 'New.md', 'Text words', [['New.md', 'Text words']]],
] as const)
  await test(`the draft of a closed page ${name}`, async (t) => {
    const { store, id, run, saves } = await afterCrash(t, ['Plan']);
    await store.cacheServerNote(...area, {
      fileId: id('Taken'),
      path: 'Taken.md',
      kind: 'note',
      revisionId: 'head-taken',
      digest: await contentDigest('Text'),
      text: 'Text',
      document: startDocument('Text'),
      epoch: 1,
    });
    await store.saveDraft({
      ...place,
      workingCopyId: 'closed page',
      fileId: id('Plan'),
      baseRevisionId: 'head-Plan',
      text,
      path,
      knownPath: 'Plan.md',
      deleted: false,
      sequence: 3,
    });
    await run();
    assert.deepEqual(await saves(), expected);
    const opened = await store.readCachedNote(...area, id('Plan'));
    assert.deepEqual(
      [opened?.text, opened?.workingCopyId],
      [text, 'closed page'],
    );
    const held = await store.readFileSaveSnapshot(...area, id('Plan'));
    assert.equal(held.hasUncheckpointedDraft, expected.length === 0);
  });

await test('a draft that needs a choice of the person stays as it is', async (t) => {
  const { store, id, change, run, saves } = await afterCrash(t, ['Plan']);
  await store.saveDraft({
    ...place,
    workingCopyId: 'closed page',
    fileId: id('Plan'),
    baseRevisionId: 'head-Plan',
    text: 'Text words',
    path: 'Plan.md',
    deleted: false,
    sequence: 3,
  });
  await change('Plan', 'Plan.md', 'Other text');
  const opened = await store.readCachedNote(...area, id('Plan'));
  assert.equal(opened?.stale, true);
  await run();
  assert.deepEqual(await saves(), []);
});

await test('words that a Discard left do not go out at a start', async (t) => {
  const { store, run, saves } = await afterCrash(t, ['Plan']);
  await run();
  const mutationId = (await store.pending(...area))[0]?.input.mutationId ?? '';
  await store.markConflict('me', mutationId, { errorCode: 'quota' });
  await store.discardQueueEntry('me', mutationId, 'drop');
  await run();
  assert.deepEqual(await saves(), []);
  assert.equal(await findWaitingWork(store, place, true, noOpenNote), 'unsent');
});

await test('a note that got its version in the meantime gets no other', async (t) => {
  const { store, run, saves } = await afterCrash(t, ['Plan']);
  const notes = await store.waitingWords(...area);
  await run();
  const [entry] = await store.pending(...area);
  await store.dropDraft(...area, 'closed page');
  assert.ok(entry);
  const late: WordsStore = {
    ...store,
    waitingWords: (accountId, workspaceId, fileId) =>
      fileId === undefined
        ? Promise.resolve(notes)
        : store.waitingWords(accountId, workspaceId, fileId),
    checkpoint: () => assert.fail('The note has its version.'),
  };
  await saveWaitingWords(late, place, always);
  assert.equal((await saves()).length, 1);
});

await test('a note that changes under its save does not stop the others', async (t) => {
  const { store, id, saves } = await afterCrash(t, ['One', 'Two']);
  const failing = (kind: 'stale' | 'quota'): WordsStore => ({
    ...store,
    checkpoint: (draft, ...rest) =>
      draft.fileId === id('One')
        ? Promise.reject(new LocalStorageError(kind, 'refused'))
        : store.checkpoint(draft, ...rest),
  });
  await assert.rejects(saveWaitingWords(failing('quota'), place, always));
  assert.deepEqual(await saves(), []);
  await saveWaitingWords(failing('stale'), place, always);
  assert.deepEqual(await saves(), [['Two.md', 'Text words']]);
});

/** Accepts each save that comes in the queue, as the tab that sends does. */
function sendAll(t: TestContext, store: LocalStore): void {
  const send = async (): Promise<void> => {
    const [entry] = await store.pending(...area);
    if (entry === undefined) return;
    const { mutationId, revisions } = entry.input;
    await store.acknowledge('me', [
      {
        mutationId,
        revisionIds: revisions.map(({ id }) => id),
        cursor: '1',
        superseded: [],
        revisions: [],
      },
    ]);
  };
  t.after(
    store.subscribe((change) => {
      if (change.kind === 'queue') void send();
    }),
  );
}

await test('a sign-out sends the words first and then asks nothing', async (t) => {
  const { store, run } = await afterCrash(t, ['Plan']);
  sendAll(t, store);
  const startedAt = performance.now();
  assert.equal(
    await findWaitingWork(store, place, true, noOpenNote, 5000),
    'none',
  );
  assert.ok(performance.now() - startedAt < 2500);
  await run();
  assert.deepEqual(await store.pending(...area), []);
});

await test('a slow image does not stop the words of a closed note at a sign-out', async (t) => {
  const { store, saves } = await afterCrash(t, ['Plan']);
  const { promise: reached, resolve } = Promise.withResolvers<void>();
  const images = {
    running: () => true,
    settled: () => {
      resolve();
      return new Promise<void>(() => {});
    },
  };
  const open = { ...noOpenNote, images };
  await foundAtLimit(t, reached, store, place, true, open);
  assert.deepEqual(await saves(), [['Plan.md', 'Text words']]);
});

await test('a sign-out sends the words of an image that went up in time', async (t) => {
  const { store } = await afterCrash(t, []);
  let isUp = false;
  const saved: boolean[] = [];
  const open: OpenNotes = {
    ...savedBy(() => {
      saved.push(isUp);
      return Promise.resolve();
    }),
    images: {
      running: () => !isUp,
      settled: () => {
        isUp = true;
        return Promise.resolve();
      },
    },
  };
  assert.equal(await findWaitingWork(store, place, true, open), 'none');
  assert.deepEqual(saved, [false, true]);
});

await test('a sign-out waits for the last version of an open note', async (t) => {
  const { store, id, run } = await afterCrash(t, ['Plan']);
  sendAll(t, store);
  const close = holdOpenNote(id('Plan'));
  const waits = findWaitingWork(store, place, true, noOpenNote, 5000);
  setTimeout(() => {
    close();
    void run();
  }, 50);
  assert.equal(await waits, 'none');
});

for (const [name, maySend, open] of [
  ['with no connection', false, false],
  ['when the note is open in a tab', true, true],
  ['when the server does not answer', true, false],
] as const)
  await test(`a sign-out asks about words that stay: ${name}`, async (t) => {
    const { store, id, saves } = await afterCrash(t, ['Plan']);
    if (open) t.after(holdOpenNote(id('Plan')));
    const { promise: waits, resolve } = Promise.withResolvers<void>();
    const watched: WordsStore = {
      ...store,
      pending: async (...args) => {
        const entries = await store.pending(...args);
        resolve();
        return entries;
      },
    };
    assert.equal(
      maySend
        ? await foundAtLimit(t, waits, watched, place, true, noOpenNote)
        : await findWaitingWork(store, place, false, noOpenNote, ampleMs),
      'unsent',
    );
    assert.equal((await saves()).length, maySend && !open ? 1 : 0);
  });

await test('a sign-out waits for a save that goes out', async (t) => {
  const { store, run } = await afterCrash(t, ['Plan']);
  await run();
  setTimeout(() => {
    sendAll(t, store);
    void store.pending(...area).then(([entry]) => {
      if (entry !== undefined)
        void store.markSending('me', entry.input.mutationId, 'digest');
    });
  }, 50);
  assert.equal(
    await findWaitingWork(store, place, true, noOpenNote, 5000),
    'none',
  );
});

await test('a sign-out sends the last words of an open note', async (t) => {
  const { store, id, saves } = await afterCrash(t, ['Plan']);
  t.after(holdOpenNote(id('Plan')));
  sendAll(t, store);
  // An open editor saves on demand, with its lock.
  let asked = 0;
  const save = async (): Promise<void> => {
    asked += 1;
    const note = await store.readCachedNote(...area, id('Plan'));
    assert.ok(note?.document);
    await store.checkpoint(
      {
        ...place,
        workingCopyId: 'open page',
        fileId: id('Plan'),
        baseRevisionId: note.baseRevisionId,
        text: note.text,
        path: note.path,
        deleted: false,
        sequence: 1,
      },
      null,
      { kind: 'document', epoch: 1 },
    );
  };
  assert.equal(
    await findWaitingWork(store, place, true, savedBy(save), 5000),
    'none',
  );
  assert.equal(asked, 1);
  assert.deepEqual(await saves(), []);
});

await test('a sign-out finds words that become a save while it looks', async (t) => {
  const { store, run } = await afterCrash(t, ['Plan']);
  let looks = 0;
  const moving: WordsStore = {
    ...store,
    // The version comes after the first of the two last reads.
    waitingWords: async (...args) => {
      const notes = await store.waitingWords(...args);
      if ((looks += 1) === 1) await run();
      return looks === 1 ? [] : notes;
    },
  };
  assert.equal(
    await findWaitingWork(moving, place, false, noOpenNote, ampleMs),
    'unsent',
  );
});

for (const step of ['save', 'checkpoint', 'listHeldPaths'] as const)
  await test(`a sign-out ends at its limit when ${step} hangs`, async (t) => {
    const { store } = await afterCrash(t, ['Plan']);
    const { reached, call } = hang();
    const [hanging, open] =
      step === 'save'
        ? [store, savedBy(call)]
        : [{ ...store, [step]: call }, noOpenNote];
    assert.equal(
      await foundAtLimit(t, reached, hanging, place, true, open),
      'unsent',
    );
  });

await test('a sign-out asks about the kept text of a deleted note', async (t) => {
  const { store, id } = await afterCrash(t, ['Plan']);
  await store.forgetPurgedFiles(...area, [id('Plan')]);
  assert.equal((await store.recover(...area)).length, 1);
  assert.equal(
    await findWaitingWork(store, place, false, noOpenNote, ampleMs),
    'unsent',
  );
  await store.clearPrivateData('me');
  assert.equal(
    await findWaitingWork(store, place, false, noOpenNote, ampleMs),
    'none',
  );
});

await test('a sign-out asks when the store gives no answer or fails', async (t) => {
  const { store } = await afterCrash(t, []);
  const never = (): Promise<never> => new Promise(() => {});
  const fails = () => Promise.reject(new LocalStorageError('quota', 'full'));
  for (const broken of [
    { ...store, waitingWords: never },
    { ...store, pending: never },
    { ...store, waitingWords: fails },
  ])
    assert.equal(
      await findWaitingWork(broken, place, false, noOpenNote, 50),
      'unknown',
    );
});

await test('a sign-out asks about words that this device could not store', async (t) => {
  const { store } = await afterCrash(t, []);
  const never = (): Promise<never> => new Promise(() => {});
  let isStored = false;
  const open: OpenNotes = {
    save: () => Promise.resolve(),
    unwritten: () => !isStored,
  };
  const find = (from: WordsStore, limitMs = ampleMs) =>
    findWaitingWork(from, place, true, open, limitMs);
  assert.equal(await find(store), 'unwritten');
  assert.equal(await find({ ...store, pending: never }, 50), 'unwritten');
  isStored = true;
  assert.equal(await find(store), 'none');
});

await test('a job that a sign-out left at its limit writes no more notes', async (t) => {
  const { store, saves } = await afterCrash(t, ['One', 'Two']);
  const { promise: go, resolve } = Promise.withResolvers<void>();
  const { reached, call } = hang();
  const slow: WordsStore = {
    ...store,
    listHeldPaths: async (...args) => {
      void call();
      await go;
      return store.listHeldPaths(...args);
    },
  };
  const { promise: written, resolve: wrote } = Promise.withResolvers<void>();
  t.after(
    store.subscribe(({ kind }) => {
      if (kind === 'queue') wrote();
    }),
  );
  assert.equal(
    await foundAtLimit(t, reached, slow, place, true, noOpenNote),
    'unsent',
  );
  resolve();
  await written;
  await new Promise((done) => setTimeout(done, 200));
  assert.equal((await saves()).length, 1);
});

await test('a sign-out with nothing that waits asks nothing', async (t) => {
  const { store } = await afterCrash(t, []);
  assert.equal(await findWaitingWork(store, place, true, noOpenNote), 'none');
});

await test('a sign-out does not wait for a save that the server refused', async (t) => {
  const { store } = await afterCrash(t, ['Plan']);
  t.after(
    store.subscribe((change) => {
      void store.pending(...area).then(([entry]) => {
        if (change.kind === 'queue' && entry?.state === 'pending')
          return store.markConflict('me', entry.input.mutationId, {
            errorCode: 'quota',
          });
      });
    }),
  );
  const startedAt = performance.now();
  assert.equal(
    await findWaitingWork(store, place, true, noOpenNote, 5000),
    'unsent',
  );
  assert.ok(performance.now() - startedAt < 2500);
});

await test('a permanently deleted note sends nothing', async (t) => {
  const { store, id, run, saves } = await afterCrash(t, ['Gone', 'Plan']);
  const from = await store.readCursor(...area);
  const gone = [{ file: null, purgedFileId: id('Gone') }];
  const running = run();
  await store.applyRemoteChanges(...area, gone, '1', from);
  await running;
  await store.forgetPurgedFiles(...area, [id('Gone')]);
  await run();
  assert.deepEqual(await saves(), [['Plan.md', 'Text words']]);
  assert.equal(await store.readCachedNote(...area, id('Gone')), null);
});

await test('a start sends no words of a second account', async (t) => {
  const { store, id, run, saves } = await afterCrash(t, ['Plan']);
  const second = { ...place, accountId: 'second' };
  await saveWaitingWords(store, second, always);
  assert.deepEqual(await store.pending('second', 'area'), []);
  assert.deepEqual(await saves(), []);
  assert.equal(
    await findWaitingWork(store, second, true, noOpenNote, ampleMs),
    'none',
  );
  await run();
  assert.equal((await saves()).length, 1);
  assert.equal(await store.readCachedNote('second', 'area', id('Plan')), null);
});

for (const [name, clear] of [
  ['the person signs out', (store: LocalStore) => store.clearPrivateData('me')],
  [
    'the workspace removes the person',
    async (store: LocalStore) =>
      store.clearWorkspaceAccess(
        ...area,
        await store.workspaceAccessCopies(...area),
        true,
      ),
  ],
] as const)
  await test(`a job writes nothing back when ${name}`, async (t) => {
    // The data goes at each step of the first note, and then at the second.
    for (const step of ['read', 'names', 'write', 'next'] as const) {
      const { store, id, saves } = await afterCrash(t, ['One', 'Two']);
      let isAllowed = true;
      const end = async (): Promise<void> => {
        isAllowed = false;
        await clear(store);
      };
      const ending: WordsStore = {
        ...store,
        waitingWords: async (...args) => {
          const words = await store.waitingWords(...args);
          if (step === 'read' && args[2] !== undefined) await end();
          return words;
        },
        listHeldPaths: async (...args) => {
          if (step === 'names') await end();
          return store.listHeldPaths(...args);
        },
        checkpoint: async (...args) => {
          if (step === 'write') await end();
          const entry = await store.checkpoint(...args);
          if (step === 'next') await end();
          return entry;
        },
      };
      await saveWaitingWords(ending, place, async () => isAllowed).catch(
        () => {},
      );
      assert.deepEqual(await saves(), [], step);
      assert.deepEqual(await store.waitingWords(...area), [], step);
      assert.equal(await store.readCachedNote(...area, id('Two')), null, step);
    }
  });

await test('the right to send that moves during a job leaves one save for each note', async (t) => {
  const { store, saves } = await afterCrash(t, ['One', 'Two', 'Three']);
  let owner = 'first';
  const holds = (tab: string) => async () => owner === tab;
  const second = Promise.withResolvers<unknown>();
  const losing: WordsStore = {
    ...store,
    checkpoint: async (...args) => {
      if (owner === 'first') {
        owner = 'second';
        void saveWaitingWords(store, place, holds('second')).then(
          second.resolve,
          second.reject,
        );
      }
      return store.checkpoint(...args);
    },
  };
  await saveWaitingWords(losing, place, holds('first'));
  await second.promise;
  assert.deepEqual((await saves()).map(([path]) => path).sort(), [
    'One.md',
    'Three.md',
    'Two.md',
  ]);
});

for (const [arrives, result] of [
  ['before', 'stays'],
  ['after', 'gets the save that was on its way'],
] as const)
  await test(`Trash of another device that arrives ${arrives} the last read ${result}`, async (t) => {
    const { store, id, run, saves } = await afterCrash(t, ['Plan']);
    // A save that the server refused keeps the row of the note live.
    await run();
    const [refused] = await store.pending(...area);
    const document = await store.readNoteDocument(...area, id('Plan'));
    assert.ok(refused && document);
    await store.markConflict('me', refused.input.mutationId, {
      errorCode: 'quota',
    });
    const editor = openBoundNote(document.bytes, 'Text words more');
    editor.release();
    assert.ok(editor.startWork);
    await store.appendNoteWork(
      ...area,
      id('Plan'),
      1,
      editor.startWork,
      'closed page',
    );
    const trash = async (): Promise<void> => {
      const file = {
        fileId: id('Plan'),
        path: 'Plan.md',
        fileKind: 'note' as const,
        deleted: true,
        revisionId: 'trash',
        digest: await contentDigest(''),
        text: '',
        document: null,
      };
      const from = await store.readCursor(...area);
      const changes = [{ file, purgedFileId: null }];
      assert.ok(await store.applyRemoteChanges(...area, changes, '1', from));
    };
    const late: WordsStore = {
      ...store,
      waitingWords: async (accountId, workspaceId, fileId) => {
        if (fileId === undefined)
          return store.waitingWords(accountId, workspaceId);
        if (arrives === 'before') await trash();
        const words = await store.waitingWords(accountId, workspaceId, fileId);
        if (arrives === 'after') await trash();
        return words;
      },
    };
    await saveWaitingWords(late, place, always);
    const sent = (await store.pending(...area)).slice(1);
    for (const { input } of sent) {
      assert.deepEqual(
        input.revisions.map(({ parents }) => parents),
        [['head-Plan']],
      );
      assert.ok(!JSON.stringify(input).includes('trash'));
    }
    assert.equal((await saves()).length, arrives === 'before' ? 1 : 2);
    const kept = await store.readNoteDocument(...area, id('Plan'));
    assert.ok(kept);
    const opened = openBoundNote(kept.bytes, 'Text words more');
    opened.release();
    assert.equal(opened.startWork, null);
  });
