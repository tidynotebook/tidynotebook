/**
 * The sentence that a refused set of moves shows.
 *
 * A move is one store operation, so one failure covers the whole set. The
 * message names the note when one note moves and a count when several do, and
 * it never prints a machine code.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import { openLocalStore, startDocument } from '@tidynotebook/storage-browser';
import { LocalStorageError } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { folderMoves, type PathMove } from '../../lib/folder-moves.ts';
import { applyMoves, moveFailureMessage } from './apply-moves.ts';

await test('a refused move of one note names that note', () => {
  assert.equal(
    moveFailureMessage(
      [{ fileId: 'a', from: 'a.md', toPath: 'Work/Plan.md' }],
      new Error('any'),
    ),
    'Plan did not move. Try again.',
  );
});

await test('a full device asks the person to free space', () => {
  assert.equal(
    moveFailureMessage(
      [{ fileId: 'a', from: 'a.md', toPath: 'Work/Plan.md' }],
      new LocalStorageError('quota', 'no space'),
    ),
    'Plan did not move. Free device space and try again.',
  );
});

await test('a refused move of several notes states a whole count', () => {
  assert.equal(
    moveFailureMessage(
      [
        { fileId: 'a', from: 'a.md', toPath: 'Work/One.md' },
        { fileId: 'b', from: 'b.md', toPath: 'Work/Two.md' },
      ],
      new Error('any'),
    ),
    '2 notes did not move. Try again.',
  );
});

await test('another local failure keeps the general sentence', () => {
  assert.equal(
    moveFailureMessage(
      [{ fileId: 'a', from: 'a.md', toPath: 'Plan.md' }],
      new LocalStorageError('stale', 'the file changed'),
    ),
    'Plan did not move. Try again.',
  );
});

const place = ['me', 'area'] as const;

/** A device that holds these notes, by their path. */
async function device(t: TestContext, paths: readonly string[]) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  const text = 'Words';
  for (const path of paths)
    await store.cacheServerNote(...place, {
      fileId: path,
      path,
      kind: 'note',
      revisionId: `head of ${path}`,
      digest: await contentDigest(text),
      text,
      document: startDocument(text),
      epoch: 1,
    });
  const list = async () =>
    (await store.listLocalFiles(...place)).map(({ fileId, path }) => ({
      fileId,
      path,
    }));
  return {
    store,
    paths: async () => (await list()).map(({ path }) => path).sort(),
    apply: async (...moves: readonly (readonly [string, string])[]) => {
      const { problem } = await applyMoves(store, ...place, {
        moves: moves.map(([from, toPath]): PathMove => ({
          fileId: from,
          from,
          toPath,
        })),
        folders: [],
        emptyFolders: [],
      });
      return problem;
    },
    /** One folder action, planned from the list at this moment. */
    applyFolder: (
      notes: Awaited<ReturnType<typeof list>>,
      from: string,
      to: string,
      emptyFolders: readonly string[] = [],
    ) =>
      applyMoves(store, ...place, {
        moves: folderMoves(notes, from, to),
        folders: [{ from, to }],
        emptyFolders,
      }),
    list,
    /** The first write takes longer than the next action of the person. */
    slow: () => {
      const moveFiles = store.moveFiles.bind(store);
      const mock = t.mock.method(store, 'moveFiles', moveFiles);
      mock.mock.mockImplementationOnce(async (...args) => {
        await new Promise((done) => setTimeout(done, 20));
        return moveFiles(...args);
      });
    },
  };
}

await test('a move and a rename that start from the same list both stay', async (t) => {
  for (const [first, second] of [
    ['B/Plan.md', 'A/Roadmap.md'],
    ['A/Roadmap.md', 'B/Plan.md'],
  ] as const) {
    const { paths, apply } = await device(t, ['A/Plan.md']);
    assert.deepEqual(
      await Promise.all([
        apply(['A/Plan.md', first]),
        apply(['A/Plan.md', second]),
      ]),
      [null, null],
    );
    assert.deepEqual(await paths(), ['B/Roadmap.md']);
  }
});

await test('a note with another new folder or name stays, and the message names its place', async (t) => {
  const { store, paths, apply } = await device(t, ['A/Plan.md', 'A/Other.md']);
  await store.moveFiles(...place, [
    { fileId: 'A/Plan.md', toPath: 'B/Roadmap.md' },
  ]);
  assert.equal(
    await apply(['A/Other.md', 'C/Other.md'], ['A/Plan.md', 'C/Plan.md']),
    'Plan is now at B/Roadmap, so nothing changed.',
  );
  assert.equal(
    await apply(['A/Plan.md', 'A/Budget.md']),
    'Plan is now at B/Roadmap, so nothing changed.',
  );
  assert.deepEqual(await paths(), ['A/Other.md', 'B/Roadmap.md']);
});

await test('a name that is in use in the present folder stops the rename', async (t) => {
  const { store, paths, apply } = await device(t, [
    'A/Plan.md',
    'B/Roadmap.md',
  ]);
  await store.moveFiles(...place, [
    { fileId: 'A/Plan.md', toPath: 'B/Plan.md' },
  ]);
  assert.match(
    (await apply(['A/Plan.md', 'A/Roadmap.md'])) ?? '',
    /^A note named B\/Roadmap already exists there\./,
  );
  assert.deepEqual(await paths(), ['B/Plan.md', 'B/Roadmap.md']);
});

await test('each move names the path that it starts from, and a write that finds another one runs again', async (t) => {
  const { store, paths, apply } = await device(t, ['A/Plan.md']);
  const moveFiles = store.moveFiles.bind(store);
  const sent: unknown[] = [];
  t.mock.method(
    store,
    'moveFiles',
    async (...args: Parameters<typeof moveFiles>) => {
      if (sent.length === 0)
        await moveFiles(...place, [
          { fileId: 'A/Plan.md', toPath: 'B/Plan.md' },
        ]);
      sent.push(...args[2].map(({ from, toPath }) => ({ from, toPath })));
      return moveFiles(...args);
    },
  );
  assert.equal(await apply(['A/Plan.md', 'A/Roadmap.md']), null);
  assert.deepEqual(sent, [
    { from: ['A/Plan.md'], toPath: 'A/Roadmap.md' },
    { from: ['B/Plan.md'], toPath: 'B/Roadmap.md' },
  ]);
  assert.deepEqual(await paths(), ['B/Roadmap.md']);
});

await test('the last action of a person counts when it starts before the first one is saved', async (t) => {
  for (const [first, second, result] of [
    ['A/Plan.md', 'B/Plan.md', 'B/Plan.md'],
    ['One.md', 'Two.md', 'Two.md'],
  ] as const) {
    const { paths, apply, slow } = await device(t, ['Plan.md']);
    slow();
    assert.deepEqual(
      await Promise.all([
        apply(['Plan.md', first]),
        apply(['Plan.md', second]),
      ]),
      [null, null],
    );
    assert.deepEqual(await paths(), [result]);
  }
});

await test('a move of this person does not hide a later move of another device', async (t) => {
  const { store, paths, apply } = await device(t, ['Plan.md']);
  assert.equal(await apply(['Plan.md', 'A/Plan.md']), null);
  await store.moveFiles(...place, [{ fileId: 'Plan.md', toPath: 'C/Plan.md' }]);
  assert.equal(
    await apply(['Plan.md', 'B/Plan.md']),
    'Plan is now at C/Plan, so nothing changed.',
  );
  assert.deepEqual(await paths(), ['C/Plan.md']);
});

await test('a folder stays complete when another device moves one of its notes during the write', async (t) => {
  const { store, paths, apply } = await device(t, ['A/One.md', 'A/Two.md']);
  const moveFiles = store.moveFiles.bind(store);
  t.mock.method(
    store,
    'moveFiles',
    async (...args: Parameters<typeof moveFiles>) => {
      await moveFiles(...place, [{ fileId: 'A/Two.md', toPath: 'C/Two.md' }]);
      return moveFiles(...args);
    },
  );
  assert.equal(
    await apply(['A/One.md', 'B/One.md'], ['A/Two.md', 'B/Two.md']),
    'Two is now at C/Two, so nothing changed.',
  );
  assert.deepEqual(await paths(), ['A/One.md', 'C/Two.md']);
});

await test('a second action on a folder starts from the result of the first one', async (t) => {
  for (const [first, second, result] of [
    ['G/F', 'H', 'G/H'],
    ['H', 'G/F', 'G/H'],
    ['H', 'K', 'K'],
    ['G/F', 'Z/F', 'Z/F'],
  ] as const) {
    const { paths, applyFolder, list, slow } = await device(t, [
      'F/m.md',
      'F/Sub/n.md',
      'G/other.md',
      'Z/other.md',
    ]);
    const notes = await list();
    slow();
    const done = await Promise.all([
      applyFolder(notes, 'F', first),
      applyFolder(notes, 'F', second),
    ]);
    assert.deepEqual(
      done.map(({ problem }) => problem),
      [null, null],
    );
    assert.deepEqual(done[1].folders, [{ from: first, to: result }]);
    assert.deepEqual(
      await paths(),
      [
        `${result}/m.md`,
        `${result}/Sub/n.md`,
        'G/other.md',
        'Z/other.md',
      ].sort(),
    );
  }
});

await test('a second action follows the folder also when another device uses its old path', async (t) => {
  const { store, paths, applyFolder, list } = await device(t, [
    'F/m.md',
    'Z/x.md',
  ]);
  const notes = await list();
  const moveFiles = store.moveFiles.bind(store);
  t.mock
    .method(store, 'moveFiles', moveFiles)
    .mock.mockImplementationOnce(async (...args) => {
      await moveFiles(...place, [{ fileId: 'Z/x.md', toPath: 'F/x.md' }]);
      return moveFiles(...args);
    });
  await Promise.all([
    applyFolder(notes, 'F', 'G/F'),
    applyFolder(notes, 'F', 'H'),
  ]);
  assert.deepEqual(await paths(), ['F/x.md', 'G/H/m.md']);
});

await test('a list that is behind the last folder move still finds the folder', async (t) => {
  const { paths, applyFolder, list } = await device(t, ['F/m.md', 'X/F/a.md']);
  const notes = await list();
  await applyFolder(notes, 'F', 'H');
  assert.equal((await applyFolder(notes, 'F', 'G/F')).problem, null);
  assert.deepEqual(await paths(), ['G/H/m.md', 'X/F/a.md']);
  // A folder that has this path again is the one that the person sees.
  await applyFolder(await list(), 'X/F', 'F');
  assert.equal((await applyFolder(await list(), 'F', 'Last')).problem, null);
  assert.deepEqual(await paths(), ['G/H/m.md', 'Last/a.md']);
});

await test('a folder action takes the notes that the folder holds at its turn', async (t) => {
  const { paths, apply, applyFolder, list, slow } = await device(t, [
    'F/m.md',
    'F/n.md',
    'Z/other.md',
  ]);
  const notes = await list();
  slow();
  const [, second] = await Promise.all([
    apply(['F/n.md', 'Z/n.md']),
    applyFolder(notes, 'F', 'H'),
  ]);
  assert.equal(second.problem, null);
  assert.deepEqual(await paths(), ['H/m.md', 'Z/n.md', 'Z/other.md']);
});

await test('a note goes into the folder that the person chose after a rename of that folder', async (t) => {
  const { paths, apply, applyFolder, list, slow } = await device(t, [
    'F/m.md',
    'Plan.md',
  ]);
  const notes = await list();
  slow();
  await Promise.all([
    applyFolder(notes, 'F', 'H'),
    apply(['Plan.md', 'F/Plan.md']),
  ]);
  assert.deepEqual(await paths(), ['H/Plan.md', 'H/m.md']);
});

await test('two notes with one name do not go to one folder one after the other', async (t) => {
  const { paths, apply, slow } = await device(t, ['A/P.md', 'B/P.md']);
  slow();
  const [first, second] = await Promise.all([
    apply(['A/P.md', 'C/P.md']),
    apply(['B/P.md', 'C/P.md']),
  ]);
  assert.equal(first, null);
  assert.match(second ?? '', /^A note named C\/P already exists there\./);
  assert.deepEqual(await paths(), ['B/P.md', 'C/P.md']);
});

await test('two folders with one name do not become one folder', async (t) => {
  const { paths, applyFolder, list, slow } = await device(t, [
    'A/F/m.md',
    'B/F/n.md',
  ]);
  const notes = await list();
  slow();
  const [, second] = await Promise.all([
    applyFolder(notes, 'A/F', 'C/F'),
    applyFolder(notes, 'B/F', 'C/F'),
  ]);
  assert.match(
    second.problem ?? '',
    /^A folder named F already exists there\./,
  );
  assert.deepEqual(await paths(), ['B/F/n.md', 'C/F/m.md']);
});

await test('a folder does not go into a folder that it holds since the last action', async (t) => {
  const { paths, applyFolder, list, slow } = await device(t, [
    'F/m.md',
    'G/n.md',
  ]);
  const notes = await list();
  slow();
  const [, second] = await Promise.all([
    applyFolder(notes, 'F', 'G/F'),
    applyFolder(notes, 'G', 'F/G'),
  ]);
  assert.match(second.problem ?? '', /^A folder cannot move into itself\./);
  assert.deepEqual(await paths(), ['G/F/m.md', 'G/n.md']);
});

await test('only a folder that this device remembers can move without a note', async (t) => {
  const { applyFolder } = await device(t, ['A/One.md']);
  assert.deepEqual(await applyFolder([], 'Ideas', 'Thoughts'), {
    problem: 'The folder Ideas is not there now, so nothing changed.',
    folders: [],
  });
  assert.deepEqual(await applyFolder([], 'Ideas', 'Thoughts', ['Ideas']), {
    problem: null,
    folders: [{ from: 'Ideas', to: 'Thoughts' }],
  });
});
