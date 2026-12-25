import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  commitChangeset,
  listTagRenameExceptions,
  listTagRenames,
  listTags,
  previewTagRename,
  startTagRename,
  stepTagRename,
  updateFileChangeset,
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
  const renameId = randomUUID();
  const step = (action: TagRenameAction, over: TagRenameStore = store) =>
    stepTagRename(over, actor, workspaceId, renameId, action);
  return {
    workspaceId,
    actor,
    notes,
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
        store.documents.readText(
          documents.get(fileId)?.bytes ?? new Uint8Array(),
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
    '1.md left edited',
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
  assert.deepEqual(valueOf(await step('rename')), undone);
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

void test('the erase of a workspace deletes its renames and their undo work', async () => {
  const { workspaceId, renameId, start, run } = await open(['#area', '#area']);
  const other = await open(['#area']);
  for (const rename of [{ start, run }, other]) {
    await rename.start('area', 'field');
    await rename.run('rename');
  }
  await database.admin.query(
    'insert into workspace_erasures (workspace_id) values ($1)',
    [workspaceId],
  );
  let erased = false;
  for (let batch = 0; batch < 100 && !erased; batch += 1) {
    const { rows } = await database.admin.query(
      'select notesapp_erase_workspace_batch($1, 1000) as done',
      [workspaceId],
    );
    erased = rows[0]?.done === true;
  }
  assert.ok(erased);
  const { rows } = await database.admin.query(
    `select rename_id from tag_rename_notes where rename_id = any($1)
     union all select id from tag_renames where id = any($1)`,
    [[renameId, other.renameId]],
  );
  assert.deepEqual(rows, [
    { rename_id: other.renameId },
    { rename_id: other.renameId },
  ]);
});
