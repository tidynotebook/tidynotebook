import assert from 'node:assert/strict';
import test from 'node:test';
import type { ConnectedAppChange } from '@tidynotebook/api-client';
import { appRuns } from '../../lib/app-changes.ts';
import { readPages, type AppChangePage } from './read-pages.ts';

const link = (id: string): ConnectedAppChange => ({
  workspaceId: 'w',
  changesetId: 'moved',
  revisionId: id,
  fileId: `file-${id}`,
  kind: 'note',
  path: `${id}.md`,
  deleted: false,
  at: '2026-12-24T10:00:00Z',
  before: {
    revisionId: `before-${id}`,
    path: `${id}.md`,
    deleted: false,
    sameApp: false,
  },
  linkUpdate: true,
  file: {
    headRevisionId: id,
    path: `${id}.md`,
    deleted: false,
    restoredFrom: null,
  },
});
const pages: readonly AppChangePage[] = [
  { changes: [link('a'), link('b')], nextCursor: '1' },
  { changes: [{ ...link('c'), linkUpdate: false }], nextCursor: '2' },
  { changes: [link('d')], nextCursor: null },
];
const page = (cursor: string | null) =>
  Promise.resolve(pages[Number(cursor ?? 0)] ?? null);
const hasRow = ({ changes }: Pick<AppChangePage, 'changes'>) =>
  appRuns(changes).length > 0;

await test('a page of hidden link updates reads on until the list has a row', async () => {
  const seen: number[] = [];
  const list = await readPages(null, hasRow, page, ({ changes }) =>
    seen.push(changes.length),
  );
  assert.deepEqual(seen, [2, 3]);
  assert.equal(list?.nextCursor, '2');
});

await test('a page that cannot be read keeps the pages before it', async () => {
  const seen: number[] = [];
  const list = await readPages(
    null,
    () => false,
    (cursor) => (cursor === '1' ? Promise.resolve(null) : page(cursor)),
    ({ changes }) => seen.push(changes.length),
  );
  assert.equal(list, null);
  assert.deepEqual(seen, [2]);
});

await test('each read goes on until it knows if an undone row of a later day is undone', async () => {
  const file = {
    headRevisionId: 'back',
    path: 'n.md',
    deleted: false,
    restoredFrom: 'mine',
  };
  const saved = (id: string, before: string, sameApp: boolean, at: string) => ({
    ...link(id),
    fileId: 'n',
    path: 'n.md',
    linkUpdate: false,
    at,
    before: { revisionId: before, path: 'n.md', deleted: false, sameApp },
    file,
  });
  const late = saved('a2', 'a1', true, '2026-12-24T10:00:00Z');
  const early = saved('a1', 'mine', false, '2026-12-20T10:00:00Z');
  const list = await readPages(
    { changes: [late], carried: new Map(), nextCursor: '1' },
    () => true,
    () => Promise.resolve({ changes: [early], nextCursor: '2' }),
    () => undefined,
  );
  assert.deepEqual(
    list?.changes.map(({ revisionId }) => revisionId),
    ['a2', 'a1'],
  );
});
