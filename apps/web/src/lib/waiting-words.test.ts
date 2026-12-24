import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import { openBoundNote } from '@tidynotebook/editor';
import { openLocalStore, startDocument } from '@tidynotebook/storage-browser';
import { LocalStorageError, type LocalStore } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { holdOpenNote, whileNoteIsClosed } from './open-note-lock.ts';
import {
  saveWaitingWords,
  workWaits,
  type WordsStore,
} from './waiting-words.ts';

const place = { accountId: 'me', workspaceId: 'area' } as const;
const area = ['me', 'area'] as const;
const always = (): Promise<boolean> => Promise.resolve(true);
let device = 0;

/** A device whose page ended after the last key in each of `notes`. */
async function afterCrash(t: TestContext, notes: readonly string[]) {
  device += 1;
  const prefix = `${String(device)}-`;
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
    databaseName: `device-${String(device)}`,
  });
  t.after(() => store.close());
  const served = startDocument('Text');
  const editor = openBoundNote(served, 'Text words');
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

await test('one start saves 20 notes at most', async (t) => {
  const names = Array.from({ length: 21 }, (_, at) => `Note ${String(at)}`);
  const { run, saves } = await afterCrash(t, names);
  await run();
  assert.equal((await saves()).length, 20);
  await run();
  assert.equal((await saves()).length, 21);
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
  assert.equal(await workWaits(store, place, true, 50), true);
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
    waitingWords: () => Promise.resolve(notes),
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
  assert.equal(await workWaits(store, place, true, 5000), false);
  assert.ok(performance.now() - startedAt < 2500);
  await run();
  assert.deepEqual(await store.pending(...area), []);
});

await test('a sign-out waits for the last version of an open note', async (t) => {
  const { store, id, run } = await afterCrash(t, ['Plan']);
  sendAll(t, store);
  const close = holdOpenNote(id('Plan'));
  const waits = workWaits(store, place, true, 5000);
  setTimeout(() => {
    close();
    void run();
  }, 50);
  assert.equal(await waits, false);
});

for (const [name, maySend, open] of [
  ['with no connection', false, false],
  ['when the note is open in a tab', true, true],
  ['when the server does not answer', true, false],
] as const)
  await test(`a sign-out asks about words that stay: ${name}`, async (t) => {
    const { store, id, saves } = await afterCrash(t, ['Plan']);
    if (open) t.after(holdOpenNote(id('Plan')));
    assert.equal(await workWaits(store, place, maySend, 50), true);
    assert.equal((await saves()).length, maySend && !open ? 1 : 0);
  });

await test('a sign-out asks at once about a save that waits', async (t) => {
  const { store, run } = await afterCrash(t, ['Plan']);
  await run();
  const startedAt = performance.now();
  assert.equal(await workWaits(store, place, true, 5000), true);
  assert.ok(performance.now() - startedAt < 2500);
});

await test('a sign-out with nothing that waits asks nothing', async (t) => {
  const { store } = await afterCrash(t, []);
  assert.equal(await workWaits(store, place, true), false);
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
  assert.equal(await workWaits(store, place, true, 5000), true);
  assert.ok(performance.now() - startedAt < 2500);
});
