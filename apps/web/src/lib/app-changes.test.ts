import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AcceptedRevision,
  ConnectedAppChange,
} from '@tidynotebook/api-client';
import {
  afterUndo,
  appRuns,
  dayIsRead,
  goesOn,
  runStates,
  runText,
  statesAreKnown,
  undoOf,
  withOlder,
  type AppChangeList,
  type AppRun,
  type AppRunState,
} from './app-changes.ts';

const listOf = (
  changes: readonly ConnectedAppChange[],
  nextCursor: string | null = null,
): AppChangeList => ({ changes, carried: new Map(), nextCursor });

function statesOf(list: AppChangeList): readonly (AppRunState | undefined)[] {
  const runs = appRuns(list.changes);
  const states = runStates(runs, list.carried);
  return runs.map((run) => states.get(run.newest.revisionId));
}

function change(
  revisionId: string,
  before: string | null,
  over: Partial<ConnectedAppChange> & {
    readonly beforePath?: string;
    readonly beforeDeleted?: boolean;
    readonly sameApp?: boolean;
    readonly restoredFrom?: string;
    readonly head?: string;
  } = {},
): ConnectedAppChange {
  const {
    beforePath,
    beforeDeleted = false,
    sameApp = false,
    restoredFrom = null,
    head,
    ...rest
  } = over;
  const path = rest.path ?? 'Plan.md';
  return {
    workspaceId: 'w',
    changesetId: `set-${revisionId}`,
    revisionId,
    fileId: 'plan',
    kind: 'note',
    path,
    deleted: false,
    at: '2026-12-24T10:00:00Z',
    before:
      before === null
        ? null
        : {
            revisionId: before,
            path: beforePath ?? path,
            deleted: beforeDeleted,
            sameApp,
          },
    linkUpdate: false,
    file: {
      headRevisionId: head ?? revisionId,
      path,
      deleted: rest.deleted ?? false,
      restoredFrom,
    },
    ...rest,
  };
}

function only(runs: readonly AppRun[]): AppRun {
  assert.equal(runs.length, 1);
  const [run] = runs;
  assert.ok(run);
  return run;
}

function accepted(
  fileId: string,
  revisionId: string,
  parent: string,
  path: string,
): AcceptedRevision {
  return {
    revisionId,
    fileId,
    parents: [parent],
    path,
    deleted: false,
    digest: '',
    size: 0,
    actorAccountId: 'me',
    serverTime: '2026-12-24T11:00:00Z',
    message: null,
    merged: false,
    epoch: 1,
    acceptedState: null,
  };
}

await test('versions that follow each other are one row, and an undo goes before the first', () => {
  const list = listOf([
    change('a2', 'a1'),
    change('a1', 'mine', { head: 'a2' }),
  ]);
  const run = only(appRuns(list.changes));
  assert.equal(run.count, 2);
  assert.equal(runText(run), 'Edited, 2 changes');
  assert.deepEqual(statesOf(list), ['ready']);
  assert.deepEqual(undoOf(run), {
    kind: 'restore',
    revisionId: 'mine',
    path: 'Plan.md',
  });
});

await test('the work of a person between two versions of the app makes two rows', () => {
  const list = listOf([
    change('a2', 'mine2'),
    change('a1', 'mine1', { head: 'a2' }),
  ]);
  assert.deepEqual(statesOf(list), ['ready', 'changed']);
});

await test('an undo of a new note moves it to Trash, and nothing is left to undo after that', () => {
  const run = only(appRuns([change('a1', null)]));
  assert.equal(runText(run), 'Created');
  assert.deepEqual(undoOf(run), { kind: 'trash' });
  const gone = listOf([
    change('a2', 'a1', { deleted: true }),
    change('a1', null, { head: 'a2' }),
  ]);
  assert.equal(
    runText(only(appRuns(gone.changes))),
    'Created, then moved to Trash',
  );
  assert.deepEqual(statesOf(gone), ['nothing']);
});

await test('a row says when the note went to Trash, came back, moved or got a new name', () => {
  const text = (item: ConnectedAppChange) => runText(only(appRuns([item])));
  assert.equal(text(change('a', 'b', { deleted: true })), 'Moved to Trash');
  assert.equal(
    text(change('a', 'b', { beforeDeleted: true })),
    'Restored from Trash',
  );
  assert.equal(
    text(change('a', 'b', { path: 'Work/Plan.md', beforePath: 'Plan.md' })),
    'Moved from the top level',
  );
  assert.equal(
    text(change('a', 'b', { path: 'Work/Plan.md', beforePath: 'Work/Old.md' })),
    'Renamed from Old',
  );
});

const move = change('move', 'mine', {
  path: 'Work/Plan.md',
  beforePath: 'Plan.md',
  changesetId: 'moved',
});
const link = change('link', 'edit', {
  fileId: 'index',
  path: 'Index.md',
  linkUpdate: true,
  changesetId: 'moved',
});
const edit = change('edit', 'old', {
  fileId: 'index',
  path: 'Index.md',
  head: 'link',
});

await test('links that follow a move show on the row of the move', () => {
  const runs = appRuns([move, link]);
  assert.equal(
    runText(only(runs)),
    'Moved from the top level, links updated in 1 note',
  );
});

await test('an undo of a move keeps the rows of the linked notes ready', () => {
  const list = listOf([move, link, edit]);
  const [moved] = appRuns(list.changes);
  assert.ok(moved);
  const next = afterUndo(list, moved, [
    accepted('plan', 'undo', 'move', 'Plan.md'),
    accepted('index', 'relink', 'link', 'Index.md'),
  ]);
  assert.deepEqual(statesOf(next), ['undone', 'ready']);
});

await test('a link that an undo wrote on the text of a person keeps that text', () => {
  const list = listOf([move, link, edit]);
  const [moved] = appRuns(list.changes);
  assert.ok(moved);
  const typed = afterUndo(list, moved, [
    accepted('plan', 'undo', 'move', 'Plan.md'),
    accepted('index', 'relink', 'typed-by-a-person', 'Index.md'),
  ]);
  assert.deepEqual(statesOf(typed), ['undone', 'changed']);
  const again = afterUndo(typed, moved, [
    accepted('plan', 'undo2', 'undo', 'Plan.md'),
    accepted('index', 'relink2', 'relink', 'Index.md'),
  ]);
  assert.deepEqual(
    statesOf(again),
    ['undone', 'changed'],
    'A second undo on top does not make the text one of the app.',
  );
});

await test('an undone row stays undone when a later undo writes its links', () => {
  const list = listOf([move, link, edit]);
  const [moved, indexed] = appRuns(list.changes);
  assert.ok(moved && indexed);
  const first = afterUndo(list, indexed, [
    accepted('index', 'back', 'link', 'Index.md'),
  ]);
  assert.deepEqual(statesOf(first), ['ready', 'undone']);
  const second = afterUndo(first, moved, [
    accepted('plan', 'undo', 'move', 'Plan.md'),
    accepted('index', 'relink', 'back', 'Index.md'),
  ]);
  assert.deepEqual(statesOf(second), ['undone', 'undone']);
});

const today = { at: '2026-12-24T10:00:00Z' };
const yesterday = { at: '2026-12-23T10:00:00Z' };

await test('a row ends at the limit of the day, in the time zone of the page', () => {
  const night = [
    change('a2', 'a1', { at: '2026-12-24T00:30:00Z' }),
    change('a1', 'mine', { at: '2026-12-23T23:30:00Z', head: 'a2' }),
  ];
  assert.equal(appRuns(night, 'UTC').length, 2);
  assert.equal(appRuns(night, 'Asia/Kolkata').length, 1);
});

await test('an undo of today leaves the changes of yesterday, which can be undone next', () => {
  const list = listOf([
    change('a2', 'a1', { ...today, sameApp: true }),
    change('a1', 'mine', { ...yesterday, head: 'a2' }),
  ]);
  const [late, early] = appRuns(list.changes);
  assert.ok(late && early);
  assert.deepEqual(undoOf(late), {
    kind: 'restore',
    revisionId: 'a1',
    path: 'Plan.md',
  });
  assert.deepEqual(statesOf(list), ['ready', 'changed']);
  const first = afterUndo(list, late, [
    accepted('plan', 'undo', 'a2', 'Plan.md'),
  ]);
  assert.deepEqual(statesOf(first), ['undone', 'ready']);
  const second = afterUndo(first, early, [
    accepted('plan', 'undo2', 'undo', 'Plan.md'),
  ]);
  assert.deepEqual(statesOf(second), ['undone', 'undone']);
});

await test('versions of one note join in each order of the list', () => {
  const run = only(
    appRuns([change('a1', 'mine', { head: 'a2' }), change('a2', 'a1')]),
  );
  assert.equal(run.newest.revisionId, 'a2');
  assert.equal(run.count, 2);
});

await test('a row that goes on on the next page says so, until the page has it', () => {
  const list = listOf(
    [change('a2', 'a1', { ...today, sameApp: true })],
    'more',
  );
  const run = only(appRuns(list.changes));
  assert.equal(goesOn(run, list), true);
  assert.equal(dayIsRead('2026-12-24', list), false);

  const full = withOlder(list, {
    changes: [change('a1', null, { ...today, head: 'a2' })],
    nextCursor: 'more',
  });
  const joined = only(appRuns(full.changes));
  assert.equal(goesOn(joined, full), false);
  assert.deepEqual(undoOf(joined), { kind: 'trash' });

  const split = withOlder(list, {
    changes: [change('a1', null, { ...yesterday, head: 'a2' })],
    nextCursor: 'more',
  });
  const [late] = appRuns(split.changes);
  assert.ok(late);
  assert.equal(goesOn(late, split), false);
  assert.equal(dayIsRead('2026-12-24', split), true);
});

await test('an undone row that goes on on the next page asks for that page', () => {
  const list = (over: object) =>
    listOf([change('a2', 'a1', { ...today, sameApp: true, ...over })], 'more');
  assert.equal(statesAreKnown(list({})), true);
  assert.equal(statesAreKnown(list({ head: 'typed' })), true);
  const undone = list({ head: 'back', restoredFrom: 'mine' });
  assert.equal(statesAreKnown(undone), false);
  const full = withOlder(undone, {
    changes: [
      change('a1', 'mine', { ...today, head: 'back', restoredFrom: 'mine' }),
    ],
    nextCursor: 'more',
  });
  assert.equal(statesAreKnown(full), true);
  assert.deepEqual(statesOf(full), ['undone']);
});

await test('an undo of an earlier day asks for the page of that day', () => {
  const undone = { head: 'back', restoredFrom: 'mine' };
  const late = change('a2', 'a1', { ...today, sameApp: true, ...undone });
  const other = change('b1', 'b0', { ...yesterday, fileId: 'other' });
  const list = listOf([late, other], 'more');
  assert.equal(statesAreKnown(list), false);
  const full = withOlder(list, {
    changes: [change('a1', 'mine', { ...yesterday, ...undone })],
    nextCursor: 'more',
  });
  assert.equal(statesAreKnown(full), true);
  assert.deepEqual(statesOf(full), ['undone', 'ready', 'undone']);

  const long = Array.from({ length: 1000 }, (_, index) =>
    change(`c${String(index)}`, 'c', { fileId: `file ${String(index)}` }),
  );
  assert.equal(statesAreKnown(listOf([late, ...long], 'more')), true);
});

await test('an older page brings the present state of a note that is already in the list', () => {
  const list = listOf([change('a2', 'mine2')], 'more');
  const next = withOlder(list, {
    changes: [change('a1', 'mine1', { ...yesterday, head: 'typed' })],
    nextCursor: null,
  });
  assert.deepEqual(statesOf(next), ['changed', 'changed']);
});

await test('a note that a person moved after an undo is not ready', () => {
  const list = listOf([
    change('a1', 'mine', {
      file: {
        headRevisionId: 'back',
        path: 'Elsewhere.md',
        deleted: false,
        restoredFrom: 'a1',
      },
    }),
  ]);
  assert.deepEqual(statesOf(list), ['changed']);
});

await test('a version that the app brings back does not hide the words of a person', () => {
  const over = { head: 'back' };
  const list = listOf([
    change('back', 'words', over),
    change('edited', 'start', over),
  ]);
  assert.deepEqual(statesOf(list), ['ready', 'changed']);
  const [run] = appRuns(list.changes);
  assert.ok(run);
  assert.deepEqual(undoOf(run), {
    kind: 'restore',
    revisionId: 'words',
    path: 'Plan.md',
  });
  const undone = listOf(
    list.changes.map((one) => ({
      ...one,
      file: { ...one.file, headRevisionId: 'undo', restoredFrom: 'words' },
    })),
  );
  assert.deepEqual(statesOf(undone), ['undone', 'changed']);
});

await test('an old version of a person that the app brings back can be undone', () => {
  assert.deepEqual(statesOf(listOf([change('back', 'second')])), ['ready']);
});
