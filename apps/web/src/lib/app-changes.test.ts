import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AcceptedRevision,
  ConnectedAppChange,
} from '@tidynotebook/api-client';
import {
  afterUndo,
  appRuns,
  runState,
  runText,
  undoOf,
  type AppRun,
} from './app-changes.ts';

const none = new Map<string, string>();

function change(
  revisionId: string,
  before: string | null,
  over: Partial<ConnectedAppChange> & {
    readonly beforePath?: string;
    readonly beforeDeleted?: boolean;
    readonly head?: string;
  } = {},
): ConnectedAppChange {
  const { beforePath, beforeDeleted = false, head, ...rest } = over;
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
          },
    linkUpdate: false,
    file: {
      headRevisionId: head ?? revisionId,
      path,
      deleted: rest.deleted ?? false,
      restoredFrom: null,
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
  const run = only(
    appRuns([change('a2', 'a1'), change('a1', 'mine', { head: 'a2' })]),
  );
  assert.equal(run.count, 2);
  assert.equal(runText(run), 'Edited, 2 changes');
  assert.equal(runState(run, none), 'ready');
  assert.deepEqual(undoOf(run), {
    kind: 'restore',
    revisionId: 'mine',
    path: 'Plan.md',
  });
});

await test('the work of a person between two versions of the app makes two rows', () => {
  const runs = appRuns([
    change('a2', 'mine2'),
    change('a1', 'mine1', { head: 'a2' }),
  ]);
  assert.deepEqual(
    runs.map((run) => runState(run, none)),
    ['ready', 'changed'],
  );
});

await test('an undo of a new note moves it to Trash, and nothing is left to undo after that', () => {
  const run = only(appRuns([change('a1', null)]));
  assert.equal(runText(run), 'Created');
  assert.deepEqual(undoOf(run), { kind: 'trash' });
  const gone = only(
    appRuns([
      change('a2', 'a1', { deleted: true }),
      change('a1', null, { head: 'a2' }),
    ]),
  );
  assert.equal(runText(gone), 'Created, then moved to Trash');
  assert.equal(runState(gone, none), 'nothing');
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
  const list = [move, link, edit];
  const [moved] = appRuns(list);
  assert.ok(moved);
  const back = [
    accepted('plan', 'undo', 'move', 'Plan.md'),
    accepted('index', 'relink', 'link', 'Index.md'),
  ];
  const next = afterUndo(list, none, moved, back);
  assert.deepEqual(
    appRuns(next.changes).map((run) => runState(run, next.carried)),
    ['undone', 'ready'],
  );
  const typed = afterUndo(list, none, moved, [
    accepted('plan', 'undo', 'move', 'Plan.md'),
    accepted('index', 'relink', 'typed-by-a-person', 'Index.md'),
  ]);
  assert.deepEqual(
    appRuns(typed.changes).map((run) => runState(run, typed.carried)),
    ['undone', 'changed'],
  );
});
