/** The rules of the folders that apps can only read, without a database. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyActor, type Actor } from '../identity/actor.ts';
import type { AppAccessChange } from './model.ts';
import type { HeadState } from './ports.ts';
import {
  changedPaths,
  dropMark,
  guardReadOnlyFolders,
  readOnlyFolderIn,
  readOnlyFor,
  setMark,
  type ReadOnlyFolder,
  type ReadOnlyFolderRepository,
} from './read-only.ts';

function actor(writer: Pick<Actor, 'appGrantId' | 'actsAs'>): Actor {
  const made = verifyActor('account', [], writer);
  if (!made.ok) throw new Error('the test actor was rejected');
  return made.value;
}

const person = actor({ actsAs: 'person' });
const server = actor({ actsAs: 'server' });
/** An API key and any later way in state nobody. */
const key = actor({});
const app = actor({ appGrantId: 'grant' });

const mark = (path: string): ReadOnlyFolder => ({ path, movedFrom: null });

const headAt = (path: string, deleted = false): HeadState => ({
  revisionId: path,
  kind: 'note',
  path,
  deleted,
});

type StoredFile = { readonly path: string; readonly deleted: boolean };

/** A workspace of file paths with the moves of the clients. */
class Folders implements ReadOnlyFolderRepository {
  readonly #marks = new Map<string, ReadOnlyFolder>();
  readonly #files = new Map<string, StoredFile>();
  /** What the last change said about the apps. */
  news: AppAccessChange | undefined;

  constructor(marks: readonly string[], files: readonly string[]) {
    for (const path of marks) this.#marks.set(path, mark(path));
    for (const path of files) this.#files.set(path, { path, deleted: false });
  }

  get marked(): readonly string[] {
    return [...this.#marks.keys()].toSorted();
  }

  /** The folder that each mark followed. */
  get origins(): Readonly<Record<string, string | null>> {
    return Object.fromEntries(
      [...this.#marks.values()].map(({ path, movedFrom }) => [path, movedFrom]),
    );
  }

  readOnlyFolders() {
    return Promise.resolve([...this.#marks.values()]);
  }

  addReadOnlyFolders(folders: readonly ReadOnlyFolder[]) {
    for (const folder of folders)
      if (!this.#marks.has(folder.path)) this.#marks.set(folder.path, folder);
    return Promise.resolve();
  }

  removeReadOnlyFolders(paths: readonly string[]) {
    for (const path of paths) this.#marks.delete(path);
    return Promise.resolve();
  }

  filesBelow(folders: readonly string[]) {
    const files = [...this.#files.values()];
    return Promise.resolve(
      new Map(
        folders.map((folder) => {
          const held = files.filter(({ path }) =>
            path.startsWith(`${folder}/`),
          );
          const live = held.filter(({ deleted }) => !deleted).length;
          return [folder, { live, all: held.length }] as const;
        }),
      ),
    );
  }

  /** Runs one changeset. A file keeps its first path as its identifier. */
  async change(
    writer: Actor,
    /** The new path, null for Trash, or a list with the path in Trash. */
    moves: Readonly<Record<string, string | readonly [string] | null>>,
  ): Promise<string | undefined> {
    const heads = new Map<string, HeadState>();
    const revisions = Object.entries(moves).map(([fileId, to]) => {
      const held = this.#files.get(fileId);
      if (held !== undefined)
        heads.set(fileId, headAt(held.path, held.deleted));
      return {
        fileId,
        path: (typeof to === 'string' ? to : to?.[0]) ?? held?.path ?? fileId,
        deleted: typeof to !== 'string',
      };
    });
    const guard = await guardReadOnlyFolders(this, writer, heads, revisions);
    if (!guard.ok) return guard.error.code;
    this.news = guard.value.appAccess;
    for (const { fileId, path, deleted } of revisions)
      this.#files.set(fileId, { path, deleted });
    await guard.value.follow();
    return undefined;
  }
}

void test('only a person and the server change a marked folder', () => {
  const files = [{ fileId: 'one', paths: ['Work/a.md'] }];
  const refused = (writer: Actor) => readOnlyFor(writer, [mark('Work')], files);
  assert.deepEqual(refused(app), ['one']);
  assert.deepEqual(refused(key), ['one']);
  assert.deepEqual(refused(actor({ appGrantId: 'grant', actsAs: 'person' })), [
    'one',
  ]);
  assert.deepEqual(refused(person), []);
  assert.deepEqual(refused(server), []);
});

void test('a mark holds for its folder and below, with the path rule of files', () => {
  const holds = (folder: string, path: string) =>
    readOnlyFor(app, [mark(folder)], [{ fileId: 'one', paths: [path] }])
      .length === 1;
  assert.ok(holds('Work', 'Work/a.md'));
  assert.ok(holds('Work', 'Work/deep/er/a.md'));
  assert.ok(holds('Work/deep', 'Work/deep/a.md'));
  assert.ok(!holds('Work', 'Workshop/a.md'));
  assert.ok(!holds('Work', 'Work'));
  assert.ok(!holds('Work', 'Work.md'));
  assert.ok(!holds('Work', 'Old/Work/a.md'));
  assert.ok(!holds('Work/deep', 'Work/a.md'));
  // Two files can differ only in case, so two folders can too.
  assert.ok(!holds('Work', 'work/a.md'));
});

void test('a file is refused for its present path and for each new one', () => {
  const heads = new Map([
    ['in', headAt('Work/a.md')],
    ['out', headAt('b.md')],
    ['free', headAt('c.md')],
  ]);
  const to = (fileId: string, path: string) => ({
    fileId,
    path,
    deleted: false,
  });
  const files = changedPaths(heads, [
    to('in', 'a.md'),
    to('out', 'Work/b.md'),
    to('free', 'Work/c.md'),
    to('free', 'c.md'),
    to('new', 'Work/d.md'),
    to('other', 'd.md'),
  ]);
  assert.deepEqual(readOnlyFor(app, [mark('Work')], files), [
    'in',
    'out',
    'free',
    'new',
  ]);
});

void test('an app cannot publish a folder that holds a mark or is below one', () => {
  const refused = (folder: string, writer = app) =>
    readOnlyFolderIn(writer, [mark('Work/private')], folder);
  assert.ok(refused('Work/private'));
  assert.ok(refused('Work/private/2026'));
  assert.ok(refused('Work'));
  assert.ok(!refused('Work/public'));
  assert.ok(!refused('Work/private', person));
});

void test('one protected file refuses the changeset of an app', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'b.md']);
  assert.equal(
    await folders.change(app, { 'b.md': 'c.md', 'Work/a.md': 'Work/z.md' }),
    'read_only_folder',
  );
  assert.equal(await folders.change(app, { 'b.md': 'c.md' }), undefined);
});

void test('the mark follows a renamed folder, and the old name keeps it', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'Work/deep/b.md']);
  await folders.change(person, {
    'Work/a.md': 'Job/a.md',
    'Work/deep/b.md': 'Job/deep/b.md',
  });
  assert.deepEqual(folders.origins, { Work: null, Job: 'Work' });
});

void test('both folders have the mark between the parts of a rename', async () => {
  const folders = new Folders(
    ['Work'],
    ['Work/a.md', 'Work/b.md', 'Work/c.md'],
  );
  await folders.change(person, {
    'Work/a.md': 'Job/a.md',
    'Work/b.md': 'Job/b.md',
  });
  assert.deepEqual(folders.marked, ['Job', 'Work']);
  assert.equal(
    await folders.change(app, { 'Work/a.md': 'a.md' }),
    'read_only_folder',
  );
  await folders.change(person, { 'Work/c.md': 'Job/c.md' });
  assert.deepEqual(folders.marked, ['Job', 'Work']);
});

void test('the mark follows two renames in a row', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'Work/b.md']);
  for (const name of ['Job', 'Office'])
    await folders.change(person, {
      'Work/a.md': `${name}/a.md`,
      'Work/b.md': `${name}/b.md`,
    });
  assert.deepEqual(folders.marked, ['Office', 'Work']);
});

void test('the marks in a folder follow the rename of the folder above', async () => {
  const folders = new Folders(
    ['Work/private', 'Work'],
    ['Work/private/a.md', 'Work/private/b.md', 'Work/c.md'],
  );
  await folders.change(person, {
    'Work/private/a.md': 'Job/private/a.md',
    'Work/private/b.md': 'Job/private/b.md',
    'Work/c.md': 'Job/c.md',
  });
  assert.deepEqual(folders.marked, [
    'Job',
    'Job/private',
    'Work',
    'Work/private',
  ]);
});

void test('one note that goes to a new folder marks it and leaves the old mark', async () => {
  const folders = new Folders(['Work'], ['Work/a.md']);
  await folders.change(person, { 'Work/a.md': 'Job/a.md' });
  assert.deepEqual(folders.marked, ['Job', 'Work']);
});

void test('a folder that holds other notes gets no mark', async () => {
  const folders = new Folders(
    ['Work'],
    ['Work/a.md', 'Work/b.md', 'Shared/c.md'],
  );
  await folders.change(person, {
    'Work/a.md': 'Shared/a.md',
    'Work/b.md': 'Shared/b.md',
  });
  assert.deepEqual(folders.marked, ['Work']);
});

void test('a note from a sub-folder gives the mark to each new folder', async () => {
  for (const [to, folder] of [
    ['Job/a.md', 'Job'],
    ['deep/a.md', 'deep'],
    ['Job/deep/a.md', 'Job'],
    ['Job/deep/b.md', 'Job'],
    ['Job/other/a.md', 'Job/other'],
    ['Old/deep/a.md', 'Old/deep'],
    ['Old/new/a.md', 'Old/new'],
    ['Old/Work/deep/a.md', 'Old/Work'],
  ] as const) {
    const folders = new Folders(['Work'], ['Work/deep/a.md', 'Old/c.md']);
    await folders.change(person, { 'Work/deep/a.md': to });
    assert.deepEqual(folders.origins, { Work: null, [folder]: 'Work' }, to);
    assert.equal(
      await folders.change(app, { 'Work/deep/a.md': 'a.md' }),
      'read_only_folder',
      to,
    );
  }
});

void test('a note that gets a new folder and a new name takes the mark along', async () => {
  const folders = new Folders(['Work'], ['Work/a.md']);
  await folders.change(person, { 'Work/a.md': 'Job/b.md' });
  assert.deepEqual(folders.marked, ['Job', 'Work']);
});

void test('a sub-folder that leaves in parts has the mark from its first note', async () => {
  const folders = new Folders(
    ['Work'],
    ['Work/x/deep/a.md', 'Work/x/b.md', 'Work/c.md'],
  );
  await folders.change(person, { 'Work/x/deep/a.md': 'Job/deep/a.md' });
  assert.deepEqual(folders.marked, ['Job', 'Work']);
  await folders.change(person, { 'Work/x/b.md': 'Job/b.md' });
  assert.deepEqual(folders.marked, ['Job', 'Work']);
  assert.equal(
    await folders.change(app, { 'Work/x/b.md': 'b.md' }),
    'read_only_folder',
  );
});

void test('a note that goes back takes the followed mark away and adds none', async () => {
  const folders = new Folders(['Work'], ['Work/deep/a.md']);
  await folders.change(person, { 'Work/deep/a.md': 'Job/a.md' });
  await folders.change(person, { 'Work/deep/a.md': 'Work/deep/a.md' });
  assert.deepEqual(folders.marked, ['Work']);
});

void test('a mark that a person took away does not come back with the next note', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'Work/deep/b.md']);
  await folders.change(person, { 'Work/a.md': 'Job/a.md' });
  await dropMark(folders, 'Job');
  await folders.change(person, { 'Work/deep/b.md': 'Job/b.md' });
  assert.deepEqual(folders.marked, ['Work']);
});

void test('a followed mark goes with its last note, and the change names the note', async () => {
  for (const to of ['Old/a.md', 'a.md']) {
    const folders = new Folders(['Work'], ['Work/a.md', 'Old/c.md']);
    await folders.change(person, { 'Work/a.md': 'Job/a.md' });
    assert.deepEqual(folders.news, {
      openedFileIds: [],
      markedFolders: ['Job'],
    });
    await folders.change(person, { 'Work/a.md': to });
    assert.deepEqual(folders.marked, ['Work'], to);
    assert.deepEqual(folders.news, {
      openedFileIds: ['Work/a.md'],
      markedFolders: [],
    });
    assert.equal(await folders.change(app, { 'Work/a.md': 'b.md' }), undefined);
  }
});

void test('a change names only the files that apps can change after it', async () => {
  const folders = new Folders(
    ['Work', 'Work/deep', 'Safe'],
    ['Work/a.md', 'Work/deep/b.md', 'Work/c.md', 'Open/d.md'],
  );
  await folders.change(person, {
    'Work/a.md': 'Open/a.md',
    'Work/deep/b.md': 'b.md',
    'Work/c.md': 'Safe/c.md',
    'Open/d.md': 'd.md',
    new: 'Open/new.md',
  });
  assert.deepEqual(folders.news, {
    openedFileIds: ['Work/a.md', 'Work/deep/b.md'],
    markedFolders: [],
  });
  await folders.change(person, { 'Open/d.md': 'Open/d.md' });
  assert.equal(folders.news, undefined);
});

void test('a note that goes to Trash from another place gives no news and no mark', async () => {
  const folders = new Folders(
    ['Work'],
    ['Work/a.md', 'Work/b.md', 'Open/c.md'],
  );
  await folders.change(person, {
    'Work/a.md': ['Open/a.md'],
    'Work/b.md': ['New/b.md'],
  });
  assert.equal(folders.news, undefined);
  assert.deepEqual(folders.marked, ['Work']);
});

void test('a followed mark goes when its last note goes to Trash in another place', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'Open/b.md']);
  await folders.change(person, { 'Work/a.md': 'New/a.md' });
  assert.deepEqual(folders.marked, ['New', 'Work']);
  await folders.change(person, { 'Work/a.md': ['Open/a.md'] });
  assert.deepEqual(folders.marked, ['Work']);
});

void test('many moves of one note leave no marks behind', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'Open/b.md']);
  for (let turn = 0; turn < 20; turn += 1) {
    await folders.change(person, { 'Work/a.md': `New${String(turn)}/a.md` });
    await folders.change(person, { 'Work/a.md': 'Open/a.md' });
    await folders.change(person, { 'Work/a.md': 'Work/a.md' });
  }
  assert.deepEqual(folders.marked, ['Work']);
});

void test('notes that scatter leave the mark in its place', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'Work/b.md']);
  await folders.change(person, { 'Work/a.md': 'a.md', 'Work/b.md': 'new.md' });
  assert.deepEqual(folders.marked, ['Work']);
});

void test('a note in Trash keeps the mark of the old folder', async () => {
  const folders = new Folders(
    ['Work'],
    ['Work/a.md', 'Work/b.md', 'Work/gone.md'],
  );
  await folders.change(person, { 'Work/gone.md': null });
  await folders.change(person, {
    'Work/a.md': 'Job/a.md',
    'Work/b.md': 'Job/b.md',
  });
  assert.deepEqual(folders.marked, ['Job', 'Work']);
  assert.equal(
    await folders.change(app, { 'Work/gone.md': 'Work/gone.md' }),
    'read_only_folder',
  );
});

void test('a folder keeps its mark when only its one sub-folder leaves', async () => {
  const folders = new Folders(['Work'], ['Work/deep/a.md', 'Work/deep/b.md']);
  await folders.change(person, {
    'Work/deep/a.md': 'Play/deep/a.md',
    'Work/deep/b.md': 'Play/deep/b.md',
  });
  assert.deepEqual(folders.marked, ['Play', 'Work']);
  assert.equal(
    await folders.change(app, { new: 'Work/new.md' }),
    'read_only_folder',
  );
});

void test('renames of a folder above do not collect marks', async () => {
  const names = Array.from({ length: 30 }, (_, n) => `f${String(n)}`);
  for (const notes of [
    ['a.md'],
    ['a.md', 'b.md'],
    ['deep/a.md', 'deep/b.md'],
  ]) {
    const paths = names.flatMap((name) =>
      notes.map((note) => `${name}/${note}`),
    );
    const folders = new Folders(
      names.map((name) => `P/${name}`),
      paths.map((path) => `P/${path}`),
    );
    for (const above of ['Q', 'R', 'S'])
      await folders.change(
        person,
        Object.fromEntries(
          paths.map((path) => [`P/${path}`, `${above}/${path}`]),
        ),
      );
    const held = folders.marked;
    assert.ok(names.every((name) => held.includes(`S/${name}`)));
    assert.equal(held.length, 60, notes.join());
  }
});

void test('a mark that followed a note goes with it, and names the first folder', async () => {
  const folders = new Folders(['Work'], ['Work/a.md']);
  await folders.change(person, { 'Work/a.md': 'Job/a.md' });
  await folders.change(person, { 'Work/a.md': 'Office/a.md' });
  assert.deepEqual(folders.origins, { Work: null, Office: 'Work' });
});

void test('a mark that followed a note stays while a note is in Trash', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'Work/b.md']);
  await folders.change(person, { 'Work/a.md': 'Job/a.md' });
  await folders.change(person, { 'Work/b.md': 'Job/b.md' });
  await folders.change(person, { 'Work/b.md': null });
  await folders.change(person, { 'Work/a.md': 'Office/a.md' });
  assert.ok(folders.marked.includes('Job'));
});

void test('notes that leave one by one do not open the folder that a person marked', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'Work/b.md']);
  await folders.change(person, { 'Work/a.md': 'Archive/a.md' });
  await folders.change(person, { 'Work/b.md': 'Archive/b.md' });
  assert.deepEqual(folders.marked, ['Archive', 'Work']);
  assert.equal(
    await folders.change(app, { new: 'Work/c.md' }),
    'read_only_folder',
  );
});

void test('a person takes over a mark that followed a note', async () => {
  const folders = new Folders(['Work'], ['Work/a.md', 'Shared/b.md']);
  await folders.change(person, { 'Work/a.md': 'Job/a.md' });
  assert.ok((await setMark(folders, 'Job')).ok);
  assert.deepEqual(folders.origins, { Work: null, Job: null });
  await folders.change(person, { 'Work/a.md': 'Shared/a.md' });
  assert.deepEqual(folders.marked, ['Job', 'Work']);
});

void test('the limit holds for a person who takes over a mark', async () => {
  const names = Array.from({ length: 100 }, (_, n) => `f${String(n)}`);
  const folders = new Folders(names, ['f0/a.md']);
  await folders.change(person, { 'f0/a.md': 'Job/a.md' });
  const refused = await setMark(folders, 'Job');
  assert.equal(
    refused.ok ? undefined : refused.error.code,
    'read_only_folder_limit',
  );
  assert.equal(folders.origins['Job'], 'f0');
  await dropMark(folders, 'f1');
  assert.ok((await setMark(folders, 'Job')).ok);
});

/** Numbers that look random and are the same in each run. */
function numbersFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return (state >>> 8) % below;
  };
}

void test('a folder that a person marked is not open to an app before a person removes the mark', async () => {
  const places = ['', 'A/', 'B/', 'A/x/', 'B/x/', 'C/', 'D/x/'];
  const names = ['A', 'B', 'A/x', 'B/x', 'C', 'D', 'D/x'];
  for (let seed = 1; seed <= 300; seed += 1) {
    const next = numbersFrom(seed);
    const pick = <T>(all: readonly T[]): T => {
      const one = all[next(all.length)];
      if (one === undefined) throw new Error('nothing to pick');
      return one;
    };
    const files = Array.from({ length: 6 }, (_, n) => ({
      id: `${pick(places)}${String(n)}.md`,
      name: `${String(n)}.md`,
    }));
    const folders = new Folders(
      [],
      files.map(({ id }) => id),
    );
    const byPerson = new Set<string>();
    for (let step = 0; step < 25; step += 1) {
      const folder = pick(names);
      const action = next(8);
      if (action < 2) {
        assert.ok((await setMark(folders, folder)).ok);
        byPerson.add(folder);
      } else if (action === 2) {
        await dropMark(folders, folder);
        byPerson.delete(folder);
      } else {
        const to = pick(places);
        const some = files.filter(() => next(3) > 0);
        const moves = some.map(({ id, name }): [string, string | null] => [
          id,
          action === 3 ? null : `${to}${name}`,
        ]);
        await folders.change(person, Object.fromEntries(moves));
      }
      for (const marked of byPerson)
        assert.equal(
          await folders.change(app, { new: `${marked}/new.md` }),
          'read_only_folder',
          `seed ${String(seed)}, step ${String(step)}, folder ${marked}`,
        );
    }
  }
});

void test('a protected note is open to an app only in a folder that held a note before', async () => {
  const places = ['', 'A/', 'A/x/', 'A/x/y/', 'B/', 'B/x/', 'C/x/y/', 'x/'];
  for (let seed = 1; seed <= 300; seed += 1) {
    const next = numbersFrom(seed);
    const pick = (): string => places[next(places.length)] ?? '';
    const paths = new Map(
      Array.from({ length: 6 }, (_, n) => {
        const path = `${pick()}${String(n)}.md`;
        return [path, path];
      }),
    );
    const folders = new Folders(['A'], [...paths.keys()]);
    const isProtected = (path: string) =>
      folders.marked.some((folder) => path.startsWith(`${folder}/`));
    for (let step = 0; step < 20; step += 1) {
      const to = pick();
      const before = [...paths.values()];
      const moves = [...paths]
        .filter(() => next(3) === 0)
        .map(([id], n): [string, string] => [
          id,
          `${to}${next(2) === 0 ? id.replaceAll('/', '') : `${String(step)}-${String(n)}.md`}`,
        ]);
      const wereProtected = new Set(
        moves
          .map(([id]) => id)
          .filter((id) => isProtected(paths.get(id) ?? '')),
      );
      await folders.change(person, Object.fromEntries(moves));
      for (const [id, path] of moves) paths.set(id, path);
      for (const [id, path] of moves)
        assert.ok(
          !wereProtected.has(id) ||
            isProtected(path) ||
            to === '' ||
            before.some((held) => held.startsWith(to)),
          `seed ${String(seed)}, step ${String(step)}, ${path}`,
        );
    }
  }
});
