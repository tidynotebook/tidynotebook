import assert from 'node:assert/strict';
import test from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import { openBoundNote } from '@tidynotebook/editor';
import {
  openLocalStore,
  readDocumentText,
  startDocument,
} from '@tidynotebook/storage-browser';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { trackLeftWork } from './left-work.ts';

const settle = () => new Promise<void>((done) => setTimeout(done, 5));

type Shared = { unversioned: boolean; readonly saves: string[] };

/** One tab with the note open, over the store that all tabs share. */
function openTab(shared: Shared, id: string) {
  let run = (): void => {};
  const left = trackLeftWork<number>({
    note: { deleted: false },
    latest: () => ({
      accountId: 'me',
      workspaceId: 'area',
      fileId: 'note',
      readOnly: false,
      store: {
        readCachedNote: async () => {
          await settle();
          return {
            fileId: 'note',
            path: 'Plan.md',
            text: 'Text',
            deleted: false,
            sequence: 0,
            baseRevisionId: 'head',
            stale: false,
            acceptedText: null,
            acceptedPath: 'Plan.md',
            acceptedRevisionId: 'head',
            document: null,
            unversioned: shared.unversioned,
          };
        },
      },
    }),
    work: { frozen: () => false },
    timers: {
      defer: (next) => {
        run = next;
        return 1;
      },
      cancel: () => {},
    },
    changed: () => {},
    versions: {
      checkpoint: async () => {
        await settle();
        shared.saves.push(id);
        shared.unversioned = false;
        return true;
      },
    },
  });
  return { ...left, pass: () => run() };
}

await test('two tabs that stay open make one version of the words of a third', async () => {
  const shared: Shared = { unversioned: true, saves: [] };
  const tabs = [openTab(shared, 'first'), openTab(shared, 'second')];
  for (const tab of tabs) tab.heard();
  for (const tab of tabs) tab.pass();
  for (let turn = 0; turn < 10; turn += 1) await settle();
  assert.deepEqual(shared.saves, ['first']);
});

await test('a tab that closes while it waits for its turn makes no version', async () => {
  const shared: Shared = { unversioned: true, saves: [] };
  const tab = openTab(shared, 'only');
  tab.heard();
  tab.pass();
  tab.stop();
  for (let turn = 0; turn < 5; turn += 1) await settle();
  assert.deepEqual(shared.saves, []);
});

for (const [moment, versions] of [
  ['never', 1],
  ['before the look', 0],
  ['between the look and the version', 0],
] as const)
  await test(`words of a closed tab, and the note goes to Trash ${moment}`, async (t) => {
    const area = ['me', 'area'] as const;
    const store = await openLocalStore('https://notes.example.test', {
      indexedDB: new IDBFactory(),
      IDBKeyRange,
    });
    t.after(() => store.close());
    const document = startDocument('one');
    const digest = await contentDigest('one');
    const note = { fileId: 'note', path: 'Plan.md', text: 'one', digest };
    await store.cacheServerNote(...area, {
      ...note,
      kind: 'note',
      revisionId: 'head',
      document,
      epoch: 1,
    });
    const closed = openBoundNote(document, 'one two');
    closed.release();
    assert.ok(closed.startWork);
    await store.appendNoteWork(...area, 'note', 1, closed.startWork, 'closed');
    const trashElsewhere = async () => {
      const file = {
        ...note,
        fileKind: 'note' as const,
        deleted: true,
        revisionId: 'trash',
        document: null,
      };
      const changes = [{ file, purgedFileId: null }];
      const from = await store.readCursor(...area);
      assert.ok(await store.applyRemoteChanges(...area, changes, '1', from));
    };
    if (moment === 'before the look') await trashElsewhere();
    let run = (): void => {};
    const ended = new Promise<void>((done) => {
      const left = trackLeftWork<number>({
        note: { deleted: false },
        latest: () => ({
          accountId: 'me',
          workspaceId: 'area',
          fileId: 'note',
          readOnly: false,
          store: {
            readCachedNote: async (...input) => {
              const held = await store.readCachedNote(...input);
              if (moment === 'between the look and the version')
                await trashElsewhere();
              if (held?.unversioned !== true) done();
              return held;
            },
          },
        }),
        work: { frozen: () => false },
        timers: {
          defer: (next) => {
            run = next;
            return 1;
          },
          cancel: () => {},
        },
        changed: () => {},
        versions: {
          checkpoint: async () => {
            const draft = {
              accountId: 'me',
              workspaceId: 'area',
              workingCopyId: 'open',
              fileId: 'note',
              baseRevisionId: 'head',
              text: 'one two',
              path: 'Plan.md',
              deleted: false,
              sequence: 1,
            };
            const source = { kind: 'document', epoch: 1 } as const;
            await store.checkpoint(draft, null, source).finally(done);
            return true;
          },
        },
      });
      left.heard();
    });
    run();
    await ended;
    assert.equal((await store.pending(...area)).length, versions);
    const kept = await store.readCachedNote(...area, 'note');
    assert.ok(kept?.document);
    assert.equal(readDocumentText(kept.document.bytes), 'one two');
    assert.equal(kept.deleted, versions === 0);
    assert.deepEqual(
      await store.waitingWords(...area),
      versions === 0 ? [{ fileId: 'note', sendsAtStart: false }] : [],
    );
  });
