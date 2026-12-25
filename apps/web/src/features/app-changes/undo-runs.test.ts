import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AcceptedRevision,
  ConnectedAppChange,
} from '@tidynotebook/api-client';
import { appRuns, type AppChangeList } from '../../lib/app-changes.ts';
import type { UndoOutcome } from './undo-run.ts';
import { undoRuns } from './undo-runs.ts';

type Head = { revision: string; path: string };

function change(
  fileId: string,
  revisionId: string,
  before: string,
  head: string,
  over: Partial<ConnectedAppChange> = {},
): ConnectedAppChange {
  const path = `${fileId}.md`;
  return {
    workspaceId: 'w',
    changesetId: `set-${revisionId}`,
    revisionId,
    fileId,
    kind: 'note',
    path,
    deleted: false,
    at: '2026-12-24T10:00:00Z',
    before: { revisionId: before, path, deleted: false, sameApp: false },
    linkUpdate: false,
    file: { headRevisionId: head, path, deleted: false, restoredFrom: null },
    ...over,
  };
}

const moved = change('Plan', 'move', 'plan-mine', 'move', {
  changesetId: 'moved',
  path: 'Work/Plan.md',
  file: {
    headRevisionId: 'move',
    path: 'Work/Plan.md',
    deleted: false,
    restoredFrom: null,
  },
});
const linked = change('Index', 'link', 'edit', 'link', {
  changesetId: 'moved',
  linkUpdate: true,
});
const edited = change('Index', 'edit', 'index-mine', 'link');
const start: AppChangeList = {
  changes: [moved, linked, edited],
  carried: new Map(),
  nextCursor: null,
};
const all = appRuns(start.changes).map(({ newest }) => newest.revisionId);

function revision(
  fileId: string,
  id: string,
  parent: string,
): AcceptedRevision {
  return {
    revisionId: id,
    fileId,
    parents: [parent],
    path: `${fileId}.md`,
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

/** A server that writes the links of Index when Plan comes back. */
function server(heads: Record<string, Head>) {
  const undone: string[] = [];
  const undoOne = (
    run: Parameters<Parameters<typeof undoRuns>[2]>[0],
  ): Promise<UndoOutcome> => {
    const { fileId, file } = run.newest;
    const head = heads[fileId];
    if (head?.revision !== file.headRevisionId)
      return Promise.resolve({ ok: false, stale: true, message: 'Stale.' });
    undone.push(fileId);
    const revisions = [revision(fileId, `undo-${fileId}`, head.revision)];
    head.revision = `undo-${fileId}`;
    const index = heads.Index;
    if (fileId === 'Plan' && index !== undefined) {
      revisions.push(revision('Index', 'relink', index.revision));
      index.revision = 'relink';
    }
    return Promise.resolve({ ok: true, revisions });
  };
  return { undone, undoOne };
}

const headsWith = (index: string): Record<string, Head> => ({
  Plan: { revision: 'move', path: 'Work/Plan.md' },
  Index: { revision: index, path: 'Index.md' },
});

await test('undo all goes over a move and the note that links to it', async () => {
  const { undone, undoOne } = server(headsWith('link'));
  const result = await undoRuns(start, all, undoOne, () => {});
  assert.deepEqual(undone, ['Plan', 'Index']);
  assert.deepEqual(result.undone, ['Plan', 'Index']);
  assert.deepEqual(result.problems, []);
});

await test('undo all keeps what a person typed in a linked note while the page was open', async () => {
  const { undone, undoOne } = server(headsWith('typed-by-a-person'));
  const steps: AppChangeList[] = [];
  const result = await undoRuns(start, all, undoOne, (list) =>
    steps.push(list),
  );
  assert.deepEqual(undone, ['Plan']);
  assert.deepEqual(result.undone, ['Plan']);
  assert.match(
    result.problems.join(),
    /^Index: Somebody changed the note after the app/,
  );
  assert.equal(steps.length, 1);

  const later = await undoRuns(result.list, all.slice(1), undoOne, () => {});
  assert.deepEqual(undone, ['Plan'], 'One undo after another undo');
  assert.equal(later.problems.length, 1);
});

await test('undo all stops when the server does not answer', async () => {
  let asked = 0;
  const result = await undoRuns(
    start,
    all,
    () => {
      asked += 1;
      return Promise.resolve({
        ok: false,
        stale: true,
        unanswered: true,
        message: 'No answer.',
      });
    },
    () => {},
  );
  assert.equal(asked, 1);
  assert.equal(result.stale, true);
  assert.deepEqual(result.undone, []);
  assert.deepEqual(result.problems, ['Plan: No answer.']);
});
