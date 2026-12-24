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
