import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  addReadOnlyFolder,
  commitChangeset,
  listTagRenameExceptions,
  listTagRenames,
  listTags,
  previewTagRename,
  startTagRename,
  stepTagRename,
  updateFileChangeset,
  verifyActor,
  type Actor,
  type DocumentRangeEdit,
  type StoredDocument,
  type TagRename,
  type TagRenameAction,
  type TagRenameStore,
} from '@tidynotebook/core';
import { tagKey } from '@tidynotebook/markdown';
import { actorOf, addMember, signUp } from '../testing/accounts.ts';
import {
  changeNote,
  refusalOf,
  rowsOf,
  valueOf,
  writeNote,
  type Note,
} from '../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { renameTagInText } from './note-parser.ts';
import {
  openWorkspaceStore,
  type WorkspaceStoreHandle,
} from './workspace-store/index.ts';

let database: TestDatabase;
let store: WorkspaceStoreHandle & TagRenameStore;
let names = 0;

before(async () => {
  database = await openTestDatabase();
  store = {
    ...openWorkspaceStore(database.appUrl, createDocumentService()),
    renameTag: renameTagInText,
  };
});
after(async () => {
  await store.close();
  await database[Symbol.asyncDispose]();
});

const tag = (name: string) => ({ name, key: tagKey(name) });

/** A workspace with some notes, and the calls of one rename of its owner. */
async function open(texts: readonly string[]) {
  names += 1;
  const account = await signUp(database, `rename${String(names)}`);
  const { workspaceId } = account;
  const actor = actorOf(account, workspaceId, 'owner');
  const notes: Note[] = [];
  for (const [index, text] of texts.entries())
    notes.push(
      await writeNote(store, actor, workspaceId, `${String(index)}.md`, text),
    );
  const renamer = (renameId: string) => {
    const step = (action: TagRenameAction, over: TagRenameStore = store) =>
      stepTagRename(over, actor, workspaceId, renameId, action);
    return {
      renameId,
      step,
      start: (from: string, to: string) =>
        startTagRename(store, actor, workspaceId, renameId, tag(from), tag(to)),
      /** Sends steps until the rename has no note left. */
      run: async (action: TagRenameAction): Promise<TagRename> => {
        for (;;) {
          const rename = valueOf(await step(action));
          if (rename.state === 'renamed' || rename.state === 'undone')
            return rename;
        }
      },
    };
  };
  const renameId = randomUUID();
  return {
    ...renamer(renameId),
    /** Another rename in the same workspace, with all its steps. */
    next: async (from: string, to: string) => {
      const other = renamer(randomUUID());
      valueOf(await other.start(from, to));
      await other.run('rename');
      return other;
    },
    workspaceId,
    actor,
    notes,
    texts: () => textsOf(actor, workspaceId, notes),
    exceptions: async () => {
      const page = valueOf(
        await listTagRenameExceptions(
          store,
          actor,
          workspaceId,
          renameId,
          null,
        ),
      );
      return page.notes
        .map(({ path, state, reason }) => `${path} ${state} ${reason}`)
        .sort();
    },
    head: async (note: Note): Promise<Note> => ({
      ...note,
      head: await headOf(actor, workspaceId, note.fileId),
    }),
  };
}

const headOf = (actor: Actor, workspaceId: string, fileId: string) =>
  store.transact(
    actor,
    workspaceId,
    async (tx) => (await tx.headStates([fileId])).get(fileId)?.revisionId ?? '',
    { readOnly: true },
  );

const textsOf = (actor: Actor, workspaceId: string, notes: readonly Note[]) =>
  store.transact(
    actor,
    workspaceId,
    async (tx) => {
      const documents = await tx.documents(notes.map(({ fileId }) => fileId));
      return notes.map(({ fileId }) =>
        valueOf(
          store.documents.readText(
            documents.get(fileId)?.bytes ?? new Uint8Array(),
          ),
        ),
      );
    },
    { readOnly: true },
  );

async function documentOf(
  actor: Actor,
  workspaceId: string,
  fileId: string,
): Promise<StoredDocument> {
  const document = await store.transact(
    actor,
    workspaceId,
    async (tx) => (await tx.documents([fileId])).get(fileId),
    { readOnly: true },
  );
  assert.ok(document);
  return document;
}

/** Saves edits as a device that knows the state `seen`, or the state of now. */
async function editNote(
  actor: Actor,
  workspaceId: string,
  note: Note,
  edits: readonly DocumentRangeEdit[],
  seen?: StoredDocument,
): Promise<void> {
  const service = store.documents;
  const old = seen ?? (await documentOf(actor, workspaceId, note.fileId));
  const input = updateFileChangeset({
    workspaceId,
    fileId: note.fileId,
    revisionId: randomUUID(),
    expectedHead: note.head,
    path: note.path,
    content: {
      kind: 'markdown',
      document: {
        work: {
          kind: 'update',
          update: service.delta(
            valueOf(service.editRanges(old.bytes, edits)).bytes,
            service.stateVector(old.bytes),
          ),
        },
        epoch: old.epoch,
        observed: service.observe(old.bytes),
      },
    },
    deleted: false,
    message: null,
    ids: {
      mutationId: randomUUID(),
      deviceId: randomUUID(),
      clientTime: new Date().toISOString(),
    },
  });
  valueOf(await commitChangeset(store, actor, input, input.mutationId));
}

const counts = ({
  state,
  waiting,
  renamed,
  kept,
  undone,
  notUndone,
}: TagRename) => ({ state, waiting, renamed, kept, undone, notUndone });

void test('a rename changes each place of the tag, and its undo puts the names back', async () => {
  const texts = [
    '---\ntags: [area, other]\n---\n\n#Area and #area/topic, `#area`',
    'No tag',
    '#areas and [#area](x.md)',
    '#field and #area',
  ];
  const {
    start,
    run,
    texts: read,
    actor,
    workspaceId,
    notes,
  } = await open(texts);
  assert.deepEqual(counts(valueOf(await start('area', 'field'))), {
    state: 'renaming',
    waiting: 2,
    renamed: 0,
    kept: 0,
    undone: 0,
    notUndone: 0,
  });
  assert.deepEqual(await read(), texts);
  const renamed = await run('rename');
  assert.equal(renamed.renamed, 2);
  assert.deepEqual(await read(), [
    '---\ntags: [field, other]\n---\n\n#field and #field/topic, `#area`',
    'No tag',
    '#areas and [#area](x.md)',
    '#field and #field',
  ]);
  const days =
    (Date.parse(renamed.undoUntil) - Date.parse(renamed.startedAt)) /
    86_400_000;
  assert.equal(Math.round(days), 7);

  assert.deepEqual(counts(await run('undo')), {
    state: 'undone',
    waiting: 0,
    renamed: 0,
    kept: 0,
    undone: 2,
    notUndone: 0,
  });
  assert.deepEqual(await read(), texts);
  const history = await store.transact(
    actor,
    workspaceId,
    (tx) => tx.listHistory(notes[0]?.fileId ?? '', { cursor: null, limit: 10 }),
    { readOnly: true },
  );
  assert.deepEqual(
    history.revisions.map(({ message, actorAccountId }) => [
      message,
      actorAccountId === actor.accountId,
    ]),
    [
      ['Undid the rename of #area to #field', true],
      ['Renamed #area to #field', true],
      [null, true],
    ],
  );
  assert.deepEqual(
    valueOf(await listTags(store, actor, workspaceId)).tags.map(
      ({ name }) => name,
    ),
    ['area', 'area/topic', 'areas', 'field', 'other'],
  );
});

void test('the undo keeps later edits, and leaves a note whose tag was edited', async () => {
  const { start, run, texts, exceptions, notes, head, actor, workspaceId } =
    await open(['One #area', 'Two #area', 'Three #area', 'Four #area']);
  await start('area', 'field');
  await run('rename');
  const [one, two, three] = notes;
  assert.ok(one && two && three);
  await editNote(actor, workspaceId, one, [
    { offset: 0, length: 0, text: 'New words. ' },
    { offset: 10, length: 0, text: ', and #field\nmore #area' },
  ]);
  await editNote(actor, workspaceId, two, [
    { offset: 10, length: 0, text: 's' },
  ]);
  valueOf(
    await changeNote(store, actor, workspaceId, await head(three), 'delete'),
  );
  assert.deepEqual(counts(await run('undo')), {
    state: 'undone',
    waiting: 0,
    renamed: 0,
    kept: 0,
    undone: 2,
    notUndone: 2,
  });
  const now = await texts();
  assert.equal(now[0], 'New words. One #area, and #field\nmore #area');
  assert.equal(now[1], 'Two #fields');
  assert.equal(now[3], 'Four #area');
  assert.deepEqual(await exceptions(), [
    '1.md left changed',
    '2.md left in-trash',
  ]);
});

void test('a rename stops between two notes, goes on, and a late request changes nothing', async () => {
  const texts = Array.from(
    { length: 60 },
    (_, at) => `Note ${String(at)} #area`,
  );
  const { start, step, run, texts: read } = await open(texts);
  await start('area', 'field');
  const first = valueOf(await step('rename'));
  assert.equal(first.state, 'renaming');
  assert.ok(first.renamed > 0 && first.waiting > 0);
  assert.equal(first.renamed + first.waiting, 60);

  const undone = await run('undo');
  assert.equal(undone.undone, first.renamed);
  assert.deepEqual(await read(), texts);
  const reading: TagRenameStore = {
    ...store,
    transact: (by, workspaceId, run, options) => {
      assert.equal(options?.readOnly, true);
      return store.transact(by, workspaceId, run, options);
    },
  };
  assert.deepEqual(valueOf(await step('rename', reading)), undone);
  assert.deepEqual(valueOf(await step('undo', reading)), undone);
  assert.deepEqual(await read(), texts);
});

void test('the other devices hear of a step one time', async () => {
  const { start, step } = await open(['One #area', 'Two #area']);
  await start('area', 'field');
  const hints: (string | undefined)[] = [];
  await step('rename', {
    ...store,
    transact: (actor, workspaceId, work, options) => {
      if (options?.readOnly !== true) hints.push(options?.hint);
      return store.transact(actor, workspaceId, work, options);
    },
  });
  assert.deepEqual(hints, [undefined, 'held', 'held', 'sent']);
});

void test('a failure between two notes leaves each note and its mark together', async () => {
  const { start, step, run, texts } = await open([
    'One #area',
    'Two #area',
    'Three #area',
  ]);
  await start('area', 'field');
  let writes = 0;
  const failing: TagRenameStore = {
    ...store,
    transact: (actor, workspaceId, work, options) =>
      store.transact(
        actor,
        workspaceId,
        async (tx) => {
          const value = await work(tx);
          if (options?.readOnly !== true) writes += 1;
          // The first write opens the step, and the third is the second note.
          if (writes === 3) throw new Error('The server stopped.');
          return value;
        },
        options,
      ),
  };
  await assert.rejects(step('rename', failing), /server stopped/);
  const half = await texts();
  assert.equal(half.filter((text) => text.includes('#field')).length, 1);
  const done = await run('rename');
  assert.equal(done.renamed, 3);
  assert.deepEqual(await texts(), ['One #field', 'Two #field', 'Three #field']);
});

void test('a save that comes first stays, and a note that always moves is kept', async () => {
  const { start, step, texts, exceptions, notes, actor, workspaceId } =
    await open(['One #area']);
  await start('area', 'field');
  const [note] = notes;
  assert.ok(note);
  let saves = 1;
  const racing: TagRenameStore = {
    ...store,
    renameTag: async (...call) => {
      if (saves > 0) {
        saves -= 1;
        await editNote(actor, workspaceId, note, [
          { offset: 0, length: 0, text: 'More. ' },
        ]);
      }
      return store.renameTag(...call);
    },
  };
  assert.equal(valueOf(await step('rename', racing)).renamed, 1);
  assert.deepEqual(await texts(), ['More. One #field']);

  saves = 100;
  const undone = valueOf(await step('undo', racing));
  assert.deepEqual([undone.state, undone.notUndone], ['undone', 1]);
  assert.deepEqual(await exceptions(), ['0.md left busy']);
});

void test('the work of an offline device merges with a rename and with its undo', async () => {
  const { start, run, texts, notes, actor, workspaceId } = await open([
    'Start #area end',
  ]);
  const [note] = notes;
  assert.ok(note);
  const old = await documentOf(actor, workspaceId, note.fileId);
  await start('area', 'field');
  await run('rename');
  await editNote(
    actor,
    workspaceId,
    note,
    [
      { offset: 0, length: 0, text: 'Offline. ' },
      { offset: 15, length: 0, text: '!' },
    ],
    old,
  );
  assert.deepEqual(await texts(), ['Offline. Start #field end!']);
  await run('undo');
  assert.deepEqual(await texts(), ['Offline. Start #area end!']);
});

void test('text that was typed offline beside a tag stays beside it', async () => {
  for (const [from, to] of [
    ['area', 'field'],
    ['a', 'b'],
  ] as const) {
    const texts = Array.from({ length: 15 }, () => `Read #${from}, today`);
    const {
      start,
      run,
      texts: read,
      notes,
      actor,
      workspaceId,
    } = await open(texts);
    const old = await Promise.all(
      notes.map(({ fileId }) => documentOf(actor, workspaceId, fileId)),
    );
    await start(from, to);
    await run('rename');
    for (const [index, note] of notes.entries())
      await editNote(
        actor,
        workspaceId,
        note,
        [
          { offset: 5, length: 0, text: 'the ' },
          { offset: 6 + from.length, length: 0, text: ' now' },
        ],
        old[index],
      );
    assert.deepEqual(
      [...new Set(await read())],
      [`Read the #${to} now, today`],
    );
    assert.equal((await run('undo')).undone, 15);
    assert.deepEqual(
      [...new Set(await read())],
      [`Read the #${from} now, today`],
    );
  }
});

/** Numbers from 0 to 1 that are the same in each run of the test. */
function numbersFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

type Word = { before: string; old: string; renamed: string; after: string };

const textOf = (words: readonly Word[], name: 'old' | 'renamed') =>
  words.map((word) => `${word.before}${word[name]}${word.after}`).join(' ');

/** Adds words beside random words of a text, and gives the edits for it. */
function addWords(
  words: readonly Word[],
  name: 'old' | 'renamed',
  random: () => number,
  added: string,
): DocumentRangeEdit[] {
  const edits: DocumentRangeEdit[] = [];
  let offset = 0;
  for (const [index, word] of words.entries()) {
    const start = offset + word.before.length;
    const end = start + word[name].length;
    offset = end + word.after.length + 1;
    if (word.before === '' && random() < 0.3) {
      word.before = `${added}${String(index)} `;
      edits.push({ offset: start, length: 0, text: word.before });
    }
    if (word.after === '' && random() < 0.3) {
      word.after = ` ${added}${String(index)}`;
      edits.push({ offset: end, length: 0, text: word.after });
    }
  }
  return edits;
}

void test('random edits before and after a rename stay after its undo', async () => {
  const random = numbersFrom(20261225);
  const kinds = (from: string, to: string) => [
    [`#${from}`, `#${to}`],
    [`#${from.toUpperCase()}`, `#${to}`],
    [`#${from}/part`, `#${to}/part`],
    [`#${from}x`, `#${from}x`],
    [`\`#${from}\``, `\`#${from}\``],
    [from, from],
    ['word', 'word'],
  ];
  for (const [from, to] of [
    ['area', 'field'],
    ['a', 'b'],
  ] as const) {
    const choices = kinds(from, to);
    const notes = Array.from({ length: 20 }, () =>
      Array.from(
        { length: 2 + Math.floor(random() * 12) },
        (_, index): Word => {
          const [old = '', renamed = ''] =
            choices[index === 0 ? 0 : Math.floor(random() * choices.length)] ??
            [];
          return { before: '', old, renamed, after: '' };
        },
      ),
    );
    const opened = await open(notes.map((words) => textOf(words, 'old')));
    const { actor, workspaceId } = opened;
    const seen = await Promise.all(
      opened.notes.map(({ fileId }) => documentOf(actor, workspaceId, fileId)),
    );
    await opened.start(from, to);
    assert.equal((await opened.run('rename')).renamed, 20);
    assert.deepEqual(
      await opened.texts(),
      notes.map((words) => textOf(words, 'renamed')),
    );
    for (const [index, words] of notes.entries()) {
      const note = opened.notes[index];
      assert.ok(note);
      const offline = addWords(words, 'old', random, 'off');
      if (offline.length > 0)
        await editNote(actor, workspaceId, note, offline, seen[index]);
      const later = addWords(words, 'renamed', random, 'new');
      if (later.length > 0)
        await editNote(actor, workspaceId, await opened.head(note), later);
    }
    assert.deepEqual(
      await opened.texts(),
      notes.map((words) => textOf(words, 'renamed')),
    );
    if (from === 'area') {
      const newer = await opened.next(to, 'third');
      assert.equal((await newer.run('undo')).undone, 20);
      assert.deepEqual(
        await opened.texts(),
        notes.map((words) => textOf(words, 'renamed')),
      );
    }
    assert.equal((await opened.run('undo')).undone, 20);
    assert.deepEqual(
      await opened.texts(),
      notes.map((words) => textOf(words, 'old')),
    );
  }
});

void test('a note with more tags than the index holds, or many places, changes too', async () => {
  const many = Array.from({ length: 230 }, (_, at) => `#t${String(at)}`);
  const texts = [`${many.join(' ')} #area`, '#area '.repeat(350).trim()];
  const { start, run, texts: read } = await open(texts);
  assert.equal(valueOf(await start('area', 'field')).waiting, 2);
  assert.equal((await run('rename')).renamed, 2);
  assert.deepEqual(
    await read(),
    texts.map((text) => text.replaceAll('#area', '#field')),
  );
  assert.equal((await run('undo')).undone, 2);
  assert.deepEqual(await read(), texts);
});

void test('a tag can move below itself, and the undo moves it back', async () => {
  const texts = ['#area and #area/topic'];
  const { start, run, texts: read } = await open(texts);
  await start('area', 'area/old');
  await run('rename');
  assert.deepEqual(await read(), ['#area/old and #area/old/topic']);
  await run('undo');
  assert.deepEqual(await read(), texts);
});

void test('the preview counts the places and names the notes that stay', async () => {
  const long = 'x'.repeat(60);
  const { workspaceId, actor, texts } = await open([
    'Before\nA line with #area and #area',
    `#area/${long}`,
    '#field',
  ]);
  const before = await texts();
  const page = valueOf(
    await previewTagRename(
      store,
      actor,
      workspaceId,
      tag('area'),
      tag('field'),
      null,
    ),
  );
  assert.deepEqual(
    { ...page, examples: page.examples.map(({ after: line }) => line).sort() },
    {
      notesToRead: 0,
      exists: true,
      notes: 2,
      places: 3,
      read: 2,
      left: 0,
      examples: [`#field/${long}`, 'A line with #field and #field'],
      exceptions: [],
      storageBytes: 6244,
      enoughStorage: true,
      next: null,
    },
  );
  const longer = valueOf(
    await previewTagRename(
      store,
      actor,
      workspaceId,
      tag('area'),
      tag('y'.repeat(50)),
      null,
    ),
  );
  assert.deepEqual(
    [
      longer.exists,
      longer.notes,
      longer.exceptions.map(({ path, reason }) => `${path} ${reason}`),
    ],
    [false, 1, ['1.md too-long']],
  );
  assert.deepEqual(await texts(), before);
});

void test('one rename is open at a time, and a repeated start is the same rename', async () => {
  const { start, run, actor, workspaceId, renameId } = await open(['#area #b']);
  const first = valueOf(await start('area', 'field'));
  assert.deepEqual(valueOf(await start('area', 'field')), first);
  assert.equal(refusalOf(await start('area', 'other')), 'mutation_reused');
  const second = () =>
    startTagRename(store, actor, workspaceId, randomUUID(), tag('b'), tag('c'));
  assert.equal(refusalOf(await second()), 'tag_rename_open');
  await run('rename');
  valueOf(await second());
  assert.deepEqual(
    valueOf(await listTagRenames(store, actor, workspaceId)).length,
    2,
  );
  await database.admin.query('delete from note_tags where workspace_id = $1', [
    workspaceId,
  ]);
  await database.admin.query(
    `update tag_renames set state = 'renamed' where workspace_id = $1`,
    [workspaceId],
  );
  assert.equal(refusalOf(await second()), 'tags_unread');
  assert.notEqual(renameId, '');
});

void test('a viewer sees a rename and cannot start, continue or undo it', async () => {
  const { start, workspaceId, renameId, texts } = await open(['#area']);
  valueOf(await start('area', 'field'));
  const account = await signUp(database, 'renameviewer');
  await addMember(database, workspaceId, account, 'viewer');
  const viewer = actorOf(account, workspaceId, 'viewer');
  assert.equal(
    valueOf(await listTagRenames(store, viewer, workspaceId)).length,
    1,
  );
  for (const refused of [
    await startTagRename(
      store,
      viewer,
      workspaceId,
      randomUUID(),
      tag('a'),
      tag('b'),
    ),
    await stepTagRename(store, viewer, workspaceId, renameId, 'rename'),
    await stepTagRename(store, viewer, workspaceId, renameId, 'undo'),
    await previewTagRename(
      store,
      viewer,
      workspaceId,
      tag('a'),
      tag('b'),
      null,
    ),
  ])
    assert.equal(refusalOf(refused), 'forbidden');
  assert.deepEqual(await texts(), ['#area']);
});

void test('the cleanup deletes a rename and its undo work after its time only', async () => {
  const old = await open(['#area', '#area too']);
  const recent = await open(['#area']);
  for (const { start, run } of [old, recent]) {
    await start('area', 'field');
    await run('rename');
  }
  await database.admin.query(
    `update tag_renames set expires_at = now() where id = $1`,
    [old.renameId],
  );
  assert.equal(refusalOf(await old.step('undo')), 'not_found');
  assert.equal(await store.cleanupTagRenames(), 3);
  assert.equal(await store.cleanupTagRenames(), 0);
  const { rows } = await database.admin.query(
    'select rename_id from tag_rename_notes where rename_id = any($1)',
    [[old.renameId, recent.renameId]],
  );
  assert.deepEqual(rows, [{ rename_id: recent.renameId }]);
  assert.equal((await recent.run('undo')).undone, 1);
  assert.deepEqual(await old.texts(), ['#field', '#field too']);
});

void test('the erase of a workspace empties the tables of its renames and its words', async () => {
  const one = await open(['#area', '#area']);
  const other = await open(['#area']);
  const both = [one, other];
  for (const { start, run } of both) {
    await start('area', 'field');
    await run('rename');
  }
  await store.settleSearchWords();
  for (const { actor, workspaceId } of both) {
    await writeNote(store, actor, workspaceId, 'late.md', 'Late words');
    for (const path of ['Home', 'Work', 'Work/deep'])
      valueOf(await addReadOnlyFolder(store, actor, workspaceId, path));
  }
  const holders = async (table: string) => {
    const { rows } = await database.admin.query<{ workspace_id: string }>(
      `select distinct workspace_id from ${table} where workspace_id = any($1)`,
      [both.map(({ workspaceId }) => workspaceId)],
    );
    return rows.map((row) => row.workspace_id);
  };
  const tables = [
    'tag_rename_notes',
    'tag_renames',
    'note_terms',
    'search_word_changes',
    'search_words',
    'read_only_folders',
  ];
  for (const table of tables)
    assert.equal((await holders(table)).length, 2, table);
  await database.admin.query(
    'insert into workspace_erasures (workspace_id) values ($1)',
    [one.workspaceId],
  );
  let erased = false;
  let batches = 0;
  for (; batches < 1000 && !erased; batches += 1) {
    const { rows } = await database.admin.query(
      'select notesapp_erase_workspace_batch($1, 1) as done',
      [one.workspaceId],
    );
    erased = rows[0]?.done === true;
  }
  assert.ok(erased);
  assert.ok(batches > tables.length);
  for (const table of tables)
    assert.deepEqual(await holders(table), [other.workspaceId], table);
  const left = Object.entries(await rowsOf(database, one.workspaceId));
  assert.deepEqual(
    left.filter(([, count]) => count !== 0),
    // The record that the workspace was erased.
    [['workspace_erasures', 1]],
  );
});

const matter = (tags: string) => `---\ntags: ${tags}\n---\n\nText\n`;

void test('a tag of one character in the properties keeps its note as it is', async () => {
  for (const [from, to, tags] of [
    ['猫', '犬', '[猫]'],
    ['a', 'b', 'a'],
    ['b', 'area', 'b'],
    ['area', 'b', '[other, area]'],
    ['😀', 'area', '[😀]'],
  ] as const) {
    const texts = Array.from({ length: 4 }, () => matter(tags));
    const opened = await open([...texts, `${matter('[x1]')}#${from}\n`]);
    const { actor, workspaceId, notes } = opened;
    const seen = await Promise.all(
      notes.map(({ fileId }) => documentOf(actor, workspaceId, fileId)),
    );
    valueOf(await opened.start(from, to));
    const { renamed, kept } = await opened.run('rename');
    assert.deepEqual([from, renamed, kept], [from, 1, 4]);
    assert.deepEqual(
      await opened.exceptions(),
      [0, 1, 2, 3].map((name) => `${String(name)}.md kept front-matter`),
    );
    const end = texts[0]?.indexOf(from, 9) ?? 0;
    for (const [index, note] of notes.slice(0, 4).entries())
      await editNote(
        actor,
        workspaceId,
        note,
        [{ offset: end + from.length, length: 0, text: ', 鳥' }],
        seen[index],
      );
    const later = matter(tags.replace(from, `${from}, 鳥`));
    assert.deepEqual((await opened.texts()).slice(0, 4), [
      later,
      later,
      later,
      later,
    ]);
    await opened.run('undo');
    assert.equal((await opened.texts())[4], `${matter('[x1]')}#${from}\n`);
  }
});

void test('a longer tag in the properties stays beside text that was typed offline', async () => {
  for (const [from, to] of [
    ['猫犬', '鳥魚'],
    ['ab', 'cb'],
    ['a/b', 'c/b'],
  ] as const) {
    const opened = await open(
      Array.from({ length: 12 }, () => matter(`[${from}]`)),
    );
    const { actor, workspaceId, notes } = opened;
    const seen = await Promise.all(
      notes.map(({ fileId }) => documentOf(actor, workspaceId, fileId)),
    );
    await opened.start(from, to);
    assert.equal((await opened.run('rename')).renamed, 12);
    for (const [index, note] of notes.entries())
      await editNote(
        actor,
        workspaceId,
        note,
        [
          { offset: 11, length: 0, text: 'x1, ' },
          { offset: 11 + from.length, length: 0, text: ', x2' },
        ],
        seen[index],
      );
    assert.deepEqual(
      [...new Set(await opened.texts())],
      [matter(`[x1, ${to}, x2]`)],
    );
    assert.equal((await opened.run('undo')).undone, 12);
    assert.deepEqual(
      [...new Set(await opened.texts())],
      [matter(`[x1, ${from}, x2]`)],
    );
  }
});

const statesOf = async (renameId: string) =>
  (
    await database.admin.query(
      'select state from tag_rename_notes where rename_id = $1',
      [renameId],
    )
  ).rows.map(({ state }) => state);

void test('an ended undo keeps no row of a note that it did not change', async () => {
  const { start, step, run, renameId } = await open(
    Array.from({ length: 60 }, () => '#area'),
  );
  await start('area', 'field');
  const { waiting, renamed } = valueOf(await step('rename'));
  assert.ok(waiting > 0 && renamed > 0);
  await run('undo');
  assert.deepEqual(new Set(await statesOf(renameId)), new Set(['undone']));
  assert.equal((await statesOf(renameId)).length, renamed);
});

void test('a workspace stores a limited number of renames', async () => {
  const { actor, workspaceId, run, start } = await open(['#area']);
  await start('area', 'field');
  await run('rename');
  const add = (state: string, count: number) =>
    database.admin.query(
      `insert into tag_renames (workspace_id, id, from_name, from_key, to_name, to_key, state, expires_at)
       select $1, gen_random_uuid(), 'x', 'x', 'y', 'y', $2, now() + interval '3 days'
         from generate_series(1, $3)`,
      [workspaceId, state, count],
    );
  const again = () =>
    startTagRename(
      store,
      actor,
      workspaceId,
      randomUUID(),
      tag('field'),
      tag('area'),
    );
  await add('renamed', 19);
  assert.equal(refusalOf(await again()), 'tag_rename_limit');
  await database.admin.query(
    `update tag_renames set state = 'undone' where workspace_id = $1 and from_key = 'x'`,
    [workspaceId],
  );
  await add('undone', 30);
  valueOf(await again());
  const { rows } = await database.admin.query(
    'select count(*)::integer as held from tag_renames where workspace_id = $1 and expires_at > now()',
    [workspaceId],
  );
  assert.ok(rows[0]?.held <= 22);
});

/** Leaves this much room to the owner of a workspace. */
const leaveRoom = (workspaceId: string, bytes: number) =>
  database.admin.query(
    `update accounts set limit_bytes = $2 + (
       select sum(u.bytes_used) from workspace_usage u join memberships o using (workspace_id)
        where o.account_id = accounts.id and o.role = 'owner')
      where id = (select account_id from memberships where workspace_id = $1 and role = 'owner')`,
    [workspaceId, bytes],
  );

const usedBytes = async (workspaceId: string): Promise<number> => {
  const { rows } = await database.admin.query<{ bytes_used: string }>(
    'select bytes_used from workspace_usage where workspace_id = $1',
    [workspaceId],
  );
  return Number(rows[0]?.bytes_used);
};

const reserve = 1024 * 1024;

void test('a rename starts only with room for all its notes', async () => {
  const { actor, workspaceId, start } = await open(
    Array.from({ length: 5 }, (_, at) => `#area ${'text '.repeat(200 + at)}`),
  );
  const enough = async () =>
    valueOf(
      await previewTagRename(
        store,
        actor,
        workspaceId,
        tag('area'),
        tag('field'),
        null,
      ),
    ).enoughStorage;
  await leaveRoom(workspaceId, reserve + 10_000);
  assert.equal(await enough(), false);
  assert.equal(refusalOf(await start('area', 'field')), 'quota');
  await leaveRoom(workspaceId, reserve + 40_000);
  assert.equal(await enough(), true);
  assert.equal(valueOf(await start('area', 'field')).waiting, 5);
});

void test('a full storage stops a rename and never its undo', async () => {
  const opened = await open(Array.from({ length: 60 }, () => '#area here'));
  const { actor, workspaceId, notes, start, step, run } = opened;
  await start('area', 'field');
  valueOf(await step('rename'));
  const first = await opened.head(notes[0] ?? assert.fail());
  const changed = (await opened.texts()).findIndex((text) =>
    text.startsWith('#field'),
  );
  const note = await opened.head(notes[changed] ?? assert.fail());
  await editNote(actor, workspaceId, note, [
    { offset: 0, length: 0, text: 'Later. ' },
  ]);
  await leaveRoom(workspaceId, 1000);
  assert.equal(refusalOf(await step('rename')), 'quota');
  const { undone, notUndone, state } = await run('undo');
  assert.deepEqual([state, notUndone], ['undone', 0]);
  assert.ok(undone > 0);
  assert.deepEqual(
    new Set(await opened.texts()),
    new Set(['#area here', 'Later. #area here']),
  );
  assert.equal(
    refusalOf(
      await changeNote(store, actor, workspaceId, first, {
        text: 'New text of a person',
      }),
    ),
    'quota',
  );
});

void test('the undos of a full account add no more than its renames paid', async () => {
  const names = Array.from({ length: 6 }, (_, at) => `name${String(at)}`);
  const opened = await open(
    Array.from({ length: 3 }, () => `#${names[0] ?? ''} `.repeat(20)),
  );
  const { actor, workspaceId, notes, next, texts } = opened;
  const before = await usedBytes(workspaceId);
  const renames = [];
  for (const [at, name] of names.slice(1).entries())
    renames.push(await next(names[at] ?? '', name));
  const paid = (await usedBytes(workspaceId)) - before;
  for (const note of notes)
    await editNote(actor, workspaceId, await opened.head(note), [
      { offset: 0, length: 0, text: 'word '.repeat(20_000) },
    ]);
  await leaveRoom(workspaceId, 0);
  const full = await usedBytes(workspaceId);
  const newest = renames.at(-1) ?? assert.fail();
  const long = await texts();
  assert.equal(refusalOf(await newest.step('undo')), 'tag_rename_storage');
  assert.ok((await usedBytes(workspaceId)) - full <= paid);
  assert.deepEqual(await texts(), long);
  await leaveRoom(workspaceId, 30_000_000);
  for (const rename of renames.toReversed())
    assert.equal((await rename.run('undo')).undone, 3);
  assert.ok((await texts()).every((text) => text.includes('#name0 #name0')));
});

void test('an undo waits for the undo of a newer rename of the same tag', async () => {
  const { start, step, run, next, texts } = await open(['#a1 and #c1']);
  await start('a1', 'b1');
  await run('rename');
  const other = await next('c1', 'd1');
  const newer = await next('b1', 'e1');
  assert.deepEqual(await texts(), ['#e1 and #d1']);
  assert.equal(refusalOf(await step('undo')), 'tag_rename_newer');
  await newer.step('undo');
  await newer.run('undo');
  assert.equal((await run('undo')).undone, 1);
  assert.deepEqual(await texts(), ['#a1 and #d1']);
  await other.run('undo');
  assert.deepEqual(await texts(), ['#a1 and #c1']);
});

void test('an undo waits until another rename is complete', async () => {
  const { actor, workspaceId, start, step, run } = await open(['#a1 #c1']);
  await start('a1', 'b1');
  await run('rename');
  valueOf(
    await startTagRename(
      store,
      actor,
      workspaceId,
      randomUUID(),
      tag('c1'),
      tag('d1'),
    ),
  );
  assert.equal(refusalOf(await step('undo')), 'tag_rename_open');
});

void test('undos from the newest rename to the oldest give each name back', async () => {
  const opened = await open([
    '---\ntags: [Area, home]\n---\n#area and #AREA/part',
    '#area first #area',
  ]);
  const { actor, workspaceId, start, run, next, texts, notes } = opened;
  const type = async (index: number, text: string, atEnd = true) => {
    const note = notes[index];
    assert.ok(note);
    const held = (await texts())[index] ?? '';
    await editNote(actor, workspaceId, await opened.head(note), [
      { offset: atEnd ? held.length : 0, length: 0, text },
    ]);
  };
  await start('area', 'field');
  await run('rename');
  await type(0, ' then #area by a person');
  const second = await next('field', 'field2');
  await type(0, ', more');
  const third = await next('field2/part', 'other');
  const fourth = await next('field2', 'fie');
  await type(1, 'Top ', false);
  assert.deepEqual(await texts(), [
    '---\ntags: [fie, home]\n---\n#fie and #other then #area by a person, more',
    'Top #fie first #fie',
  ]);
  for (const { run: runOther } of [third, fourth, second])
    assert.equal((await runOther('undo')).notUndone, 0);
  await type(0, ' end');
  assert.equal((await run('undo')).notUndone, 0);
  assert.deepEqual(await texts(), [
    '---\ntags: [Area, home]\n---\n#area and #AREA/part then #area by a person, more end',
    'Top #area first #area',
  ]);
});

void test('a rename does one step at a time', async () => {
  const { start, step } = await open(Array.from({ length: 80 }, () => '#area'));
  await start('area', 'field');
  let working = 0;
  let most = 0;
  const counted: TagRenameStore = {
    ...store,
    renameTag: async (...names) => {
      working += 1;
      most = Math.max(most, working);
      try {
        return await renameTagInText(...names);
      } finally {
        working -= 1;
      }
    },
  };
  const answers = await Promise.all(
    Array.from({ length: 6 }, () => step('rename', counted)),
  );
  for (const answer of answers) valueOf(answer);
  assert.equal(most, 1);
  assert.ok(valueOf(await step('rename')).renamed > 0);
});

void test('each note starts the time of its step again', async () => {
  const { start, step, renameId } = await open(['#area', '#area', '#area']);
  await start('area', 'field');
  const times: boolean[] = [];
  const watched: TagRenameStore = {
    ...store,
    renameTag: async (...given) => {
      const { rows } = await database.admin.query<{ held: boolean }>(
        'select step_until > now() as held from tag_renames where id = $1',
        [renameId],
      );
      times.push(rows[0]?.held === true);
      await database.admin.query(
        'update tag_renames set step_until = now() where id = $1',
        [renameId],
      );
      return renameTagInText(...given);
    },
  };
  valueOf(await step('rename', watched));
  assert.deepEqual(times, [true, true, true]);
});

void test('an undo that would change fewer places than its rename leaves the note', async () => {
  const { start, run, renameId, texts, exceptions } = await open([
    '#area and #area',
  ]);
  await start('area', 'field');
  await run('rename');
  await database.admin.query(
    'update tag_rename_notes set places = 3 where rename_id = $1 and places = 2',
    [renameId],
  );
  assert.equal((await run('undo')).notUndone, 1);
  assert.deepEqual(await texts(), ['#field and #field']);
  assert.deepEqual(await exceptions(), ['0.md left changed']);
});

void test('the identifier of an expired rename starts no other one', async () => {
  const { start, run, renameId } = await open(['#area']);
  await start('area', 'field');
  await run('rename');
  await database.admin.query(
    'update tag_renames set expires_at = now() where id = $1',
    [renameId],
  );
  assert.equal(refusalOf(await start('field', 'area')), 'mutation_reused');
});

/** The same account as an app that it connected. */
const asApp = (actor: Actor): Actor =>
  valueOf(verifyActor(actor.accountId, actor.grants));

void test('an app starts no rename when it can only read one of the notes', async () => {
  const { actor, workspaceId, start, run, texts } = await open(['#area']);
  await writeNote(store, actor, workspaceId, 'Work/a.md', '#area');
  valueOf(await addReadOnlyFolder(store, actor, workspaceId, 'Work'));
  const app = asApp(actor);
  const attempt = (from: string) =>
    startTagRename(
      store,
      app,
      workspaceId,
      randomUUID(),
      tag(from),
      tag('field'),
    );
  const refused = await attempt('area');
  assert.ok(!refused.ok);
  assert.equal(refused.error.code, 'read_only_folder');
  assert.equal(refused.error.fileIds.length, 1);
  assert.deepEqual(valueOf(await listTagRenames(store, app, workspaceId)), []);
  valueOf(await start('area', 'field'));
  assert.equal((await run('rename')).renamed, 2);
  assert.deepEqual(await texts(), ['#field']);
});

void test('a folder that a person marks during the rename of an app stays as it is', async () => {
  const { actor, workspaceId, renameId, run } = await open([]);
  await writeNote(store, actor, workspaceId, 'Work/a.md', '#area');
  await writeNote(store, actor, workspaceId, 'b.md', '#area');
  const app = asApp(actor);
  valueOf(
    await startTagRename(
      store,
      app,
      workspaceId,
      renameId,
      tag('area'),
      tag('field'),
    ),
  );
  valueOf(await addReadOnlyFolder(store, actor, workspaceId, 'Work'));
  const step = (action: TagRenameAction) =>
    stepTagRename(store, app, workspaceId, renameId, action);
  let rename = valueOf(await step('rename'));
  while (rename.state === 'renaming') rename = valueOf(await step('rename'));
  assert.deepEqual([rename.renamed, rename.kept], [1, 1]);
  const { notes } = valueOf(
    await listTagRenameExceptions(store, app, workspaceId, renameId, null),
  );
  assert.deepEqual(
    notes.map(({ path, reason }) => [path, reason]),
    [['Work/a.md', 'read-only']],
  );
  valueOf(await addReadOnlyFolder(store, actor, workspaceId, 'Home'));
  assert.equal(valueOf(await step('undo')).undone, 1);
  assert.equal((await run('undo')).undone, 1);
});
