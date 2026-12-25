import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { Draft } from '@tidynotebook/sync';
import { contentDigest } from '@tidynotebook/core';
import { startDocument } from '@tidynotebook/note-document';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;

const draft = (text: string, sequence: number, more = {}): Draft => ({
  accountId: 'me',
  workspaceId: 'area',
  workingCopyId: 'tab',
  fileId: 'new',
  baseRevisionId: null,
  text,
  path: 'Plan.md',
  knownPath: 'Plan.md',
  deleted: false,
  sequence,
  ...more,
});

async function newNote(t: TestContext) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  await store.checkpoint(draft('One', 1), null, 'text');
  await store.checkpoint(draft('One two', 2), null, 'text');
  const paths = async () =>
    (await store.pending(...place)).flatMap(({ input }) =>
      input.revisions.map(({ path }) => path),
    );
  const rename = (toPath: string) =>
    store.renameUnsentNote(...place, 'new', toPath);
  return { store, paths, rename };
}

await test('each waiting save of a new note takes the name, and no version is added', async (t) => {
  const { store, paths, rename } = await newNote(t);
  const [first] = await store.pending(...place);
  assert.ok(first);
  await store.markSending('me', first.input.mutationId, 'digest');
  await store.saveDraft(draft('One two three', 3));

  assert.equal(await rename('Plan 2.md'), true);

  assert.deepEqual(await paths(), ['Plan 2.md', 'Plan 2.md']);
  for (const entry of await store.pending(...place))
    assert.deepEqual([entry.state, entry.digest], ['pending', null]);
  const versions = await store.listCheckpoints(...place, 'new');
  assert.deepEqual(
    versions.map(({ path }) => path),
    ['Plan 2.md', 'Plan 2.md'],
  );
  const held = await store.readFileSaveSnapshot(...place, 'new');
  assert.equal(held.path, 'Plan 2.md');
  assert.equal(held.hasUncheckpointedDraft, true);
  const cached = await store.readCachedNote(...place, 'new');
  assert.equal(cached?.text, 'One two three');
});

await test('an editor that did not see the new name does not write the old one', async (t) => {
  const { store, paths, rename } = await newNote(t);
  await store.saveDraft(draft('Other tab', 1, { workingCopyId: 'other' }));
  await rename('Plan 2.md');
  await store.checkpoint(draft('One two three', 3), null, 'text');
  await store.checkpoint(
    draft('Other tab', 2, { workingCopyId: 'other' }),
    null,
    'text',
  );
  assert.deepEqual(new Set(await paths()), new Set(['Plan 2.md']));
});

await test('a name that the person chose and no version has stays in the draft', async (t) => {
  const { store, rename } = await newNote(t);
  await store.saveDraft(draft('One two', 3, { path: 'Shopping.md' }));
  await rename('Plan 2.md');
  const held = await store.readFileSaveSnapshot(...place, 'new');
  assert.equal(held.path, 'Shopping.md');
});

await test('a note that the server holds, and a parked save, keep their names', async (t) => {
  const { store, paths, rename } = await newNote(t);
  await store.cacheServerNote('me', 'area', {
    fileId: 'served',
    path: 'Served.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest('Text'),
    text: 'Text',
    document: startDocument('Text'),
    epoch: 1,
  });
  await store.moveFiles(...place, [{ fileId: 'served', toPath: 'Work.md' }]);
  assert.equal(
    await store.renameUnsentNote(...place, 'served', 'Work 2.md'),
    false,
  );
  for (const { input } of await store.pending(...place))
    if (input.revisions[0]?.fileId === 'new')
      await store.markConflict('me', input.mutationId);
  const parked = await paths();
  assert.equal(await rename('Plan 2.md'), false);
  assert.deepEqual(await paths(), parked);
});

for (const { holds, texts, madeText, isDropped } of [
  { holds: 'no words', texts: [''], madeText: null, isDropped: true },
  {
    holds: 'the text of its template',
    texts: ['# Plan'],
    madeText: '# Plan',
    isDropped: true,
  },
  {
    holds: 'words after its template',
    texts: ['# Plan', '# Plan\nMilk'],
    madeText: '# Plan',
    isDropped: false,
  },
  {
    holds: 'a template that the app cannot read',
    texts: ['# Plan'],
    madeText: null,
    isDropped: false,
  },
  {
    holds: 'an older version with words of the person',
    texts: ['# Plan', '# Plan\nMilk', '# Plan'],
    madeText: '# Plan',
    isDropped: false,
  },
  {
    holds: 'no text now, and words in an older version',
    texts: ['Milk', ''],
    madeText: null,
    isDropped: false,
  },
])
  await test(`an unsent note with ${holds} ${isDropped ? 'goes away' : 'stays'}`, async (t) => {
    const store = await openLocalStore('https://notes.example.test', {
      indexedDB: new IDBFactory(),
      IDBKeyRange,
    });
    t.after(() => store.close());
    for (const [index, text] of texts.entries())
      await store.checkpoint(draft(text, index + 1), null, 'text');
    const before = (await store.pending(...place)).length;
    assert.equal(
      await store.dropUnsentNote(...place, {
        fileId: 'new',
        path: 'Plan.md',
        madeText,
      }),
      isDropped,
    );
    const files = await store.listLocalFiles(...place);
    assert.equal(files.length, isDropped ? 0 : 1);
    assert.equal(
      (await store.pending(...place)).length,
      isDropped ? 0 : before,
    );
    assert.deepEqual(await store.recover(...place), []);
  });

await test('an empty note that has another name now stays', async (t) => {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  await store.checkpoint(draft('', 1), null, 'text');
  const note = { fileId: 'new', path: 'Day.md', madeText: null };
  assert.equal(await store.dropUnsentNote(...place, note), false);
  assert.equal((await store.listLocalFiles(...place)).length, 1);
});

await test('typed words that no version holds keep an unsent note', async (t) => {
  const { store } = await newNote(t);
  await store.saveDraft(draft('One two three', 3));
  const note = { fileId: 'new', path: 'Plan.md', madeText: 'One two' };
  assert.equal(await store.dropUnsentNote(...place, note), false);
  const cached = await store.readCachedNote(...place, 'new');
  assert.equal(cached?.text, 'One two three');
});

await test('only the change of a save on its way says that it is no new work', async (t) => {
  const { store } = await newNote(t);
  const heard: unknown[] = [];
  store.subscribe(({ kind, sending }) => {
    if (kind === 'queue') heard.push(sending);
  });
  const [first] = await store.pending(...place);
  assert.ok(first);
  await store.markSending('me', first.input.mutationId, 'digest');
  await store.checkpoint(draft('One two three', 3), null, 'text');
  assert.deepEqual(heard, [true, undefined]);
});
