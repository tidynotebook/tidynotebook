/**
 * Checks of a large move whose notes are parsed before its transaction.
 *
 * Each note is long enough for the worker, so a message to the worker while
 * the move commits shows a note that was not prepared.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test, type TestContext } from 'node:test';
import { Worker } from 'node:worker_threads';
import pg from 'pg';
import {
  commitChangeset,
  verifyActor,
  type Actor,
  type ChangesetInput,
  type PreconditionMode,
} from '@tidynotebook/core';
import { actorOf, addMember, signUp } from '../../testing/accounts.ts';
import {
  changeNote,
  refusalOf,
  valueOf,
  writeNote,
  type Note,
} from '../../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../../testing/database.ts';
import { createDocumentService } from '../document-service.ts';
import { stopNoteParser, workerNoteLength } from '../note-parser.ts';
import { movedNoteSizes, portableLinkSources } from '../key-lookup-queries.ts';
import {
  openWorkspaceStore,
  type WorkspaceStoreHandle,
  type WorkspaceStoreOptions,
} from './index.ts';
import { defaultLimits } from './prepared-notes.ts';

let database: TestDatabase;
let store: WorkspaceStoreHandle;
let names = 0;

before(async () => {
  database = await openTestDatabase();
  store = openWorkspaceStore(database.appUrl, createDocumentService());
});
after(async () => {
  stopNoteParser();
  await store.close();
  await database[Symbol.asyncDispose]();
});

const documents = createDocumentService();
const count = 6;
const filler = 'Plain words of a note. '.repeat(
  Math.ceil(workerNoteLength / 23) + 1,
);

function textOf(index: number): string {
  const next = (index + 1) % count;
  return `[Next](Note%20${String(next)}.md#part) [Site](https://example.com) #Area/n${String(next)}\n${filler}`;
}

type Place = {
  readonly actor: Actor;
  readonly workspaceId: string;
  readonly notes: readonly Note[];
  /** A note that links to a moved note and stays where it is. */
  readonly index: Note;
};

/** A workspace with a folder of linked notes and a note that links to them. */
async function openPlace(): Promise<Place> {
  names += 1;
  const account = await signUp(database, `mover${String(names)}`);
  const { workspaceId } = account;
  const actor = actorOf(account, workspaceId, 'owner');
  const notes: Note[] = [];
  for (let index = 0; index < count; index += 1)
    notes.push(
      await writeNote(
        store,
        actor,
        workspaceId,
        `Old/Note ${String(index)}.md`,
        textOf(index),
      ),
    );
  const index = await writeNote(
    store,
    actor,
    workspaceId,
    'Index.md',
    `[One](Old/Note%201.md)\n${filler}`,
  );
  return { actor, workspaceId, notes, index };
}

function moveOf({ workspaceId, notes }: Place, folder = 'New'): ChangesetInput {
  return {
    workspaceId,
    mutationId: randomUUID(),
    deviceId: randomUUID(),
    expectedHeads: Object.fromEntries(
      notes.map(({ fileId, head }) => [fileId, head]),
    ),
    revisions: notes.map(({ fileId, head, path }) => ({
      id: randomUUID(),
      fileId,
      parents: [head],
      path: path.replace('Old/', `${folder}/`),
      deleted: false,
      content: {
        kind: 'markdown',
        document: { work: { kind: 'none' }, epoch: 1, observed: null },
      },
      clientTime: new Date().toISOString(),
      message: null,
      restoredFrom: null,
    })),
  };
}

/** What the workspace holds after a move, without its random identifiers. */
async function stateOf({ workspaceId }: Place): Promise<unknown> {
  const { rows } = await database.admin.query(
    `select f.path, f.deleted, c.markdown, s.path as search_path, s.title, s.body,
            d.epoch, d.bytes,
            (select count(*)::int from revision_contributors k
              where k.workspace_id = f.workspace_id
                and k.revision_id = f.head_revision_id) as contributors,
            array(select l.source_path || ' ' || l.target_path from note_links l
                   where l.workspace_id = f.workspace_id and l.source_file_id = f.id
                   order by 1) as links,
            array(select tag.key || ' ' || tag.name
                    from note_tags t, unnest(t.keys, t.names) as tag(key, name)
                   where t.workspace_id = f.workspace_id and t.file_id = f.id
                     and t.revision_id = f.head_revision_id
                   order by 1) as tags
       from files f
       join revisions r on r.workspace_id = f.workspace_id and r.id = f.head_revision_id
       left join contents c on c.workspace_id = f.workspace_id and c.digest = r.content_digest
       left join note_documents d on d.workspace_id = f.workspace_id and d.file_id = f.id
       left join search_index s on s.workspace_id = f.workspace_id and s.file_id = f.id
      where f.workspace_id = $1
      order by f.path`,
    [workspaceId],
  );
  return rows.map(({ bytes, ...row }) => {
    const read = documents.readText(bytes);
    assert.ok(read.ok);
    const document = read.value;
    if (row.markdown !== null && !row.deleted)
      assert.equal(document, row.markdown);
    return { ...row, document };
  });
}

type Meanwhile = (place: Place) => Promise<unknown>;

/** Moves the folder, with `meanwhile` between the parse and the commit. */
async function movePrepared(
  t: TestContext,
  place: Place,
  meanwhile: Meanwhile = () => Promise.resolve(),
  input: ChangesetInput = moveOf(place),
) {
  const worker = t.mock.method(Worker.prototype, 'postMessage');
  let parsedInCommit = 0;
  const outcome = await store.withPreparedNotes(
    place.actor,
    input,
    async (prepared) => {
      await meanwhile(place);
      const before = worker.mock.callCount();
      const answer = await commitChangeset(
        prepared,
        place.actor,
        input,
        input.mutationId,
      );
      parsedInCommit = worker.mock.callCount() - before;
      return answer;
    },
  );
  worker.mock.restore();
  return { input, outcome, parsedInCommit };
}

/** The same move without a preparation. */
async function movePlain(place: Place, meanwhile: Meanwhile) {
  const input = moveOf(place);
  await meanwhile(place);
  return commitChangeset(store, place.actor, input, input.mutationId);
}

const nothing: Meanwhile = () => Promise.resolve();

void test('a prepared move writes the same rows as a move that was not prepared', async (t) => {
  const prepared = await openPlace();
  const plain = await openPlace();
  const { outcome, parsedInCommit } = await movePrepared(t, prepared);
  valueOf(outcome);
  valueOf(await movePlain(plain, nothing));
  assert.equal(parsedInCommit, 0);
  const state = await stateOf(prepared);
  assert.deepEqual(state, await stateOf(plain));
  assert.match(JSON.stringify(state), /New\/Note%201\.md/);
  assert.match(JSON.stringify(state), /"area Area","area\/n1 Area\/n1"/);
});

const changes: Record<string, { readonly run: Meanwhile }> = {
  'a note gets another text': {
    run: async ({ actor, workspaceId, notes }) => {
      const [note] = notes;
      assert.ok(note);
      valueOf(
        await changeNote(store, actor, workspaceId, note, {
          text: `[Index](../Index.md)\n${filler}`,
        }),
      );
    },
  },
  'a note moves to another folder': {
    run: async ({ actor, workspaceId, notes }) => {
      const [note] = notes;
      assert.ok(note);
      valueOf(
        await changeNote(store, actor, workspaceId, note, {
          text: textOf(0),
          path: 'Other/Note 0.md',
        }),
      );
    },
  },
  // Both notes keep their text, because the link between them stays the same.
  'a note and the target of its link move to another folder': {
    run: async (place) => {
      const input = moveOf(
        { ...place, notes: place.notes.slice(0, 2) },
        'Other',
      );
      const { actor } = place;
      valueOf(await commitChangeset(store, actor, input, input.mutationId));
    },
  },
  'a note goes to the trash': {
    run: async ({ actor, workspaceId, notes }) => {
      const [note] = notes;
      assert.ok(note);
      valueOf(await changeNote(store, actor, workspaceId, note, 'delete'));
    },
  },
  'another note starts to link to a moved note': {
    run: ({ actor, workspaceId }) =>
      writeNote(
        store,
        actor,
        workspaceId,
        'Late.md',
        `[Two](Old/Note%202.md)\n${filler}`,
      ),
  },
  'the note that links to a moved note changes': {
    run: async ({ actor, workspaceId, index }) => {
      valueOf(
        await changeNote(store, actor, workspaceId, index, {
          text: `Before [Three](Old/Note%203.md)\n${filler}`,
        }),
      );
    },
  },
};

for (const [name, { run }] of Object.entries(changes))
  void test(`the move is right when, after the parse, ${name}`, async (t) => {
    const prepared = await openPlace();
    const plain = await openPlace();
    const moved = await movePrepared(t, prepared, run);
    const expected = await movePlain(plain, run);
    assert.ok(moved.parsedInCommit > 0);
    assert.equal(refusalOf(moved.outcome), refusalOf(expected));
    assert.deepEqual(await stateOf(prepared), await stateOf(plain));
  });

void test('a member who loses the access after the parse moves nothing', async (t) => {
  const place = await openPlace();
  names += 1;
  const editor = await signUp(database, `editor${String(names)}`);
  await addMember(database, place.workspaceId, editor, 'editor');
  const before = await stateOf(place);
  const member = {
    ...place,
    actor: actorOf(editor, place.workspaceId, 'editor'),
  };
  await assert.rejects(
    movePrepared(t, member, () =>
      database.admin.query(
        'delete from memberships where workspace_id = $1 and account_id = $2',
        [place.workspaceId, editor.accountId],
      ),
    ),
    { name: 'WorkspaceUnavailableError' },
  );
  assert.deepEqual(await stateOf(place), before);
});

void test('the same move again gives the first answer and parses nothing', async (t) => {
  const place = await openPlace();
  const { input, outcome } = await movePrepared(t, place);
  const first = valueOf(outcome);
  const back = moveOf(
    {
      ...place,
      notes: first.revisions.flatMap(({ fileId, path, revisionId }) =>
        path.startsWith('New/')
          ? [{ fileId, path: path.replace('New/', 'Old/'), head: revisionId }]
          : [],
      ),
    },
    'Old',
  );
  valueOf(await commitChangeset(store, place.actor, back, back.mutationId));
  const { parsed, answer } = await preparedBefore(t, place.actor, input);
  assert.deepEqual(valueOf(answer).revisionIds, first.revisionIds);
  assert.equal(parsed, 0);
});

/** The notes that the worker parses before the commit of a move. */
async function preparedBefore(
  t: TestContext,
  actor: Actor,
  input: ChangesetInput,
  mode: PreconditionMode = 'rebase',
) {
  const worker = t.mock.method(Worker.prototype, 'postMessage');
  let parsed = 0;
  const answer = await store.withPreparedNotes(
    actor,
    input,
    (prepared) => {
      parsed = worker.mock.callCount();
      return commitChangeset(prepared, actor, input, input.mutationId, mode);
    },
    mode,
  );
  worker.mock.restore();
  return { parsed, answer };
}

/** Prepares the move of each place, and runs `meanwhile` before they end. */
async function whilePrepared(
  places: readonly Place[],
  meanwhile: () => Promise<void>,
): Promise<void> {
  const [place, ...others] = places;
  if (place === undefined) return meanwhile();
  await store.withPreparedNotes(place.actor, moveOf(place, 'Held'), () =>
    whilePrepared(others, meanwhile),
  );
}

/** Another account that can edit the workspace of a place. */
async function editorOf(place: Place): Promise<Place> {
  names += 1;
  const editor = await signUp(database, `editor${String(names)}`);
  await addMember(database, place.workspaceId, editor, 'editor');
  return { ...place, actor: actorOf(editor, place.workspaceId, 'editor') };
}

void test('one move of an account and one of a workspace is prepared at a time', async (t) => {
  const own = await openPlace();
  const shared = await editorOf(own);
  const other = await openPlace();
  await addMember(
    database,
    other.workspaceId,
    { accountId: own.actor.accountId, email: '', workspaceId: own.workspaceId },
    'editor',
  );
  const elsewhere = {
    ...other,
    actor: actorOf(
      {
        accountId: own.actor.accountId,
        email: '',
        workspaceId: own.workspaceId,
      },
      other.workspaceId,
      'editor',
    ),
  };
  const parsedBy = async (place: Place, folder: string) => {
    const input = moveOf(place, folder);
    const { parsed, answer } = await preparedBefore(t, place.actor, input);
    valueOf(answer);
    return parsed;
  };
  await whilePrepared([own], async () => {
    assert.equal(await parsedBy(shared, 'Same workspace'), 0);
    assert.equal(await parsedBy(elsewhere, 'Same account'), 0);
  });
  assert.ok((await parsedBy(own, 'Later')) > 0);
});

void test('a process prepares a limited number of moves at a time', async (t) => {
  const [first, second, third, fourth] = await Promise.all([
    openPlace(),
    openPlace(),
    openPlace(),
    openPlace(),
  ]);
  await whilePrepared([first, second], async () => {
    const { parsed, answer } = await preparedBefore(
      t,
      third.actor,
      moveOf(third),
    );
    valueOf(answer);
    assert.ok(parsed > 0);
  });
  await whilePrepared([first, second, third], async () => {
    const { parsed, answer } = await preparedBefore(
      t,
      fourth.actor,
      moveOf(fourth),
    );
    valueOf(answer);
    assert.equal(parsed, 0);
  });
});

void test('no note is prepared for an actor that can write and not read', async (t) => {
  const place = await openPlace();
  const writer = valueOf(
    verifyActor(place.actor.accountId, [
      { workspaceId: place.workspaceId, actions: ['write'] },
    ]),
  );
  const { parsed, answer } = await preparedBefore(t, writer, moveOf(place));
  valueOf(answer);
  assert.equal(parsed, 0);
});

/** The same move with another form of its first revision. */
function withFirst(
  input: ChangesetInput,
  change: Partial<ChangesetInput['revisions'][number]>,
): ChangesetInput {
  const [first, ...others] = input.revisions;
  assert.ok(first);
  return { ...input, revisions: [{ ...first, ...change }, ...others] };
}

/** Gives the first note of a place a new head. */
async function changeFirst({
  actor,
  workspaceId,
  notes,
}: Place): Promise<void> {
  const [note] = notes;
  assert.ok(note);
  const text = `Before ${textOf(0)}`;
  valueOf(await changeNote(store, actor, workspaceId, note, { text }));
}

const refusals: Record<
  string,
  {
    readonly code: string;
    readonly mode?: PreconditionMode;
    readonly move: (
      place: Place,
    ) => Promise<{ readonly input: ChangesetInput; readonly actor?: Actor }>;
  }
> = {
  'of a viewer': {
    code: 'forbidden',
    async move(place) {
      names += 1;
      const viewer = await signUp(database, `viewer${String(names)}`);
      await addMember(database, place.workspaceId, viewer, 'viewer');
      const actor = actorOf(viewer, place.workspaceId, 'viewer');
      return { input: moveOf(place), actor };
    },
  },
  'with an old head and strict preconditions': {
    code: 'stale_head',
    mode: 'strict',
    async move(place) {
      await changeFirst(place);
      return { input: moveOf(place) };
    },
  },
  'with an invalid path': {
    code: 'invalid_path',
    move: (place) =>
      Promise.resolve({
        input: withFirst(moveOf(place), { path: 'New/../Note 0.md' }),
      }),
  },
  'with an invalid graph': {
    code: 'invalid_graph',
    move: (place) =>
      Promise.resolve({ input: withFirst(moveOf(place), { parents: [] }) }),
  },
  'to the path of another note': {
    code: 'path_conflict',
    async move(place) {
      const { actor, workspaceId } = place;
      await writeNote(store, actor, workspaceId, 'New/Note 0.md', 'Here.');
      return { input: moveOf(place) };
    },
  },
  'of another generation of a note': {
    code: 'epoch_mismatch',
    move: (place) =>
      Promise.resolve({
        input: withFirst(moveOf(place), {
          content: {
            kind: 'markdown',
            document: { work: { kind: 'none' }, epoch: 2, observed: null },
          },
        }),
      }),
  },
};

for (const [name, { code, mode, move }] of Object.entries(refusals))
  void test(`no note is prepared for a move ${name}`, async (t) => {
    const place = await openPlace();
    const { input, actor = place.actor } = await move(place);
    const { parsed, answer } = await preparedBefore(t, actor, input, mode);
    assert.equal(refusalOf(answer), code);
    assert.equal(parsed, 0);
  });

void test('a move with an old head is prepared when its commit rebases', async (t) => {
  const place = await openPlace();
  await changeFirst(place);
  const { outcome, parsedInCommit } = await movePrepared(t, place);
  valueOf(outcome);
  assert.equal(parsedInCommit, 0);
});

void test('a move with strict preconditions and its current heads is prepared', async (t) => {
  const place = await openPlace();
  const input = moveOf(place);
  const { parsed, answer } = await preparedBefore(
    t,
    place.actor,
    input,
    'strict',
  );
  valueOf(answer);
  assert.equal(parsed, allParses);
});

void test('a move to a path in decomposed form is prepared for its stored path', async (t) => {
  const place = await openPlace();
  const input = moveOf(place, 'Cafe\u0301');
  const { outcome, parsedInCommit } = await movePrepared(
    t,
    place,
    nothing,
    input,
  );
  const { revisions } = valueOf(outcome);
  assert.ok(revisions.some(({ path }) => path === 'Caf\u00e9/Note 0.md'));
  assert.equal(parsedInCommit, 0);
});

/** Moves a folder in a store with these limits, and compares the rows. */
async function moveWithin(
  t: TestContext,
  preparation: NonNullable<WorkspaceStoreOptions['preparation']>,
  meanwhile: Meanwhile = nothing,
): Promise<number> {
  const place = await openPlace();
  const plain = await openPlace();
  const usual = store;
  store = openWorkspaceStore(database.appUrl, createDocumentService(), {
    preparation,
  });
  let parsed: number;
  try {
    const { outcome, parsedInCommit } = await movePrepared(t, place, meanwhile);
    valueOf(outcome);
    parsed = parsedInCommit;
  } finally {
    await store.close();
    store = usual;
  }
  valueOf(await movePlain(plain, nothing));
  assert.deepEqual(await stateOf(place), await stateOf(plain));
  return parsed;
}

/** The parses of one move: each note two times. */
const allParses = 2 * (count + 1);

void test('a move past the memory maximum commits with the notes that it has', async (t) => {
  const parsed = await moveWithin(t, { preparedBytes: 3 * workerNoteLength });
  assert.ok(parsed > 0 && parsed < allParses);
});

type Query = (this: pg.Client, ...input: unknown[]) => unknown;

/** Runs `first` in place of the first query of `wanted`. */
function onFirstRead(
  t: TestContext,
  first: (send: (statement?: string) => void) => void,
  wanted = portableLinkSources,
): void {
  const query: Query = Reflect.get(pg.Client.prototype, 'query');
  let reads = 0;
  const changed: Query = function (statement, ...rest) {
    const send = (other: unknown = statement): unknown =>
      Reflect.apply(query, this, [other, ...rest]);
    if (statement !== wanted || (reads += 1) > 1) return send();
    return first(send);
  };
  t.mock.method(pg.Client.prototype, 'query', changed);
}

void test('a move past the time limit commits', async (t) => {
  onFirstRead(t, (send) => setTimeout(send, 500));
  assert.equal(await moveWithin(t, { timeMs: 20 }), allParses);
});

void test(
  'the time limit does not wait for the note that is parsed',
  { timeout: 20_000 },
  async (t) => {
    const commits = Promise.withResolvers<void>();
    const post: (this: Worker, message: unknown) => void = Reflect.get(
      Worker.prototype,
      'postMessage',
    );
    let held = false;
    t.mock.method(
      Worker.prototype,
      'postMessage',
      function (this: Worker, message: { readonly kind: string }) {
        const send = () => {
          Reflect.apply(post, this, [message]);
        };
        // Only a preparation asks for the references alone.
        if (held || message.kind !== 'references') {
          send();
          return;
        }
        held = true;
        void commits.promise.then(send);
      },
    );
    const parsed = await moveWithin(t, { timeMs: 20 }, () => {
      commits.resolve();
      return Promise.resolve();
    });
    assert.ok(parsed > 0);
  },
);

void test('a failed read leaves only its own notes to the commit', async (t) => {
  onFirstRead(t, (send) => {
    send('select 1 / 0, $1::uuid, $2::uuid[]');
  });
  const parsed = await moveWithin(t, { batchBytes: 1 });
  assert.equal(parsed, 2);
});

void test('a failed plan leaves every note to the commit', async (t) => {
  onFirstRead(
    t,
    (send) => {
      send('select 1 / 0, $1::uuid, $2::uuid[]');
    },
    movedNoteSizes,
  );
  assert.equal(await moveWithin(t, {}), allParses);
});

void test('a note over the Markdown limits leaves only itself to the commit', async (t) => {
  const post: (this: Worker, message: unknown) => void = Reflect.get(
    Worker.prototype,
    'postMessage',
  );
  let refused = false;
  t.mock.method(
    Worker.prototype,
    'postMessage',
    function (this: Worker, message: { readonly kind: string }) {
      // Only a preparation asks for the references alone.
      const first = !refused && message.kind === 'references';
      refused ||= first;
      const text = '> '.repeat(10_000);
      Reflect.apply(post, this, [first ? { ...message, text } : message]);
    },
  );
  assert.equal(await moveWithin(t, {}), 2);
});

void test('the commit answers for a workspace that the actor cannot open', async () => {
  const place = await openPlace();
  const { actor } = await openPlace();
  const input = moveOf(place);
  let commits = 0;
  await assert.rejects(
    store.withPreparedNotes(actor, input, (prepared) => {
      commits += 1;
      return commitChangeset(prepared, actor, input, input.mutationId);
    }),
    { name: 'WorkspaceUnavailableError' },
  );
  assert.equal(commits, 1);
});

void test('a preparation has a default time and a default memory maximum', () => {
  assert.equal(defaultLimits.timeMs, 30_000);
  assert.equal(defaultLimits.preparedBytes, 16 * 1024 * 1024);
});

void test('a move that writes too many files is not prepared', async (t) => {
  assert.equal(await moveWithin(t, { files: count }), allParses);
  assert.equal(await moveWithin(t, { files: count + 1 }), 0);
});

void test('a move of many notes with little text is not prepared', async (t) => {
  const place = await openPlace();
  const notes: Note[] = [];
  for (let index = 0; index < 30; index += 1)
    notes.push(
      await writeNote(
        store,
        place.actor,
        place.workspaceId,
        `Old/Small ${String(index)}.md`,
        'Small.',
      ),
    );
  const input = moveOf({ ...place, notes });
  const { parsed, answer } = await preparedBefore(t, place.actor, input);
  valueOf(answer);
  assert.equal(parsed, 0);
});

void test('a move writes only the documents whose links change', async (t) => {
  const place = await openPlace();
  const written = async () => {
    const { rows } = await database.admin.query<{ path: string; at: string }>(
      `select f.path, d.updated_at::text as at from note_documents d
         join files f on f.workspace_id = d.workspace_id and f.id = d.file_id
        where d.workspace_id = $1`,
      [place.workspaceId],
    );
    return new Map(
      rows.map(({ path, at }) => [path.replace('New/', 'Old/'), at]),
    );
  };
  const before = await written();
  const { outcome } = await movePrepared(t, place);
  valueOf(outcome);
  const after = await written();
  assert.deepEqual(
    [...after].filter(([path, at]) => before.get(path) !== at).map(([p]) => p),
    ['Index.md'],
  );
});
