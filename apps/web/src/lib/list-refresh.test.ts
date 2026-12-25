import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorkspaceFileSummary } from '@tidynotebook/api-client';
import type { LocalFileSummary } from '@tidynotebook/sync';
import {
  feedWaitMs,
  refreshList,
  type ListRefreshPorts,
} from './list-refresh.ts';

const listed = (
  fileId: string,
  head = `${fileId}-1`,
): WorkspaceFileSummary => ({
  fileId,
  path: `${fileId}.md`,
  kind: 'note',
  headRevisionId: head,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: `2026-01-02T00:00:00.000Z`,
});
const onDevice = (
  fileId: string,
  head: string | null = `${fileId}-1`,
  deleted = false,
): LocalFileSummary => ({
  fileId,
  path: `${fileId}.md`,
  kind: 'note',
  deleted,
  updatedAt: '2026-01-03T00:00:00.000Z',
  acceptedHeadRevisionId: head,
  localHeadRevisionId: head,
  localOnly: head === null,
});

const since = Date.parse('2026-01-05T10:00:00.000Z');
const after = '2026-01-05T10:00:00.100Z';
const list = { files: [listed('a'), listed('b')], cursor: '1' };

/** A device whose feed is current, and the asks that reached the server. */
function device(over: Partial<ListRefreshPorts> = {}) {
  const asked: number[] = [];
  let waited = 0;
  let pulls = 0;
  const ports: ListRefreshPorts = {
    readCurrentAt: async () => after,
    readCursor: async () => '2',
    readDevice: async () => [onDevice('a'), onDevice('b')],
    readNewest: async (limit) => {
      asked.push(limit);
      return { files: [], nextCursor: null };
    },
    requestPull: () => {
      pulls += 1;
    },
    wait: async (ms) => {
      waited += ms;
    },
    ...over,
  };
  return { ports, asked, waited: () => waited, pulls: () => pulls };
}

await test('a list that includes the position of the feed stays as it is', async () => {
  const { ports, asked } = device({
    readCursor: async () => '1',
    readDevice: () => Promise.reject(new Error('The device was read.')),
  });
  assert.equal(await refreshList(list, since, ports), list);
  assert.deepEqual(asked, []);
});

await test('a feed that did not answer after the return needs the full list', async () => {
  for (const currentAt of [null, '2026-01-05T09:59:59.999Z']) {
    const { ports, waited, pulls } = device({
      readCurrentAt: async () => currentAt,
    });
    assert.equal(await refreshList(list, since, ports), null);
    assert.equal(waited(), feedWaitMs);
    assert.equal(pulls(), 1);
  }
});

await test('a changed and a new note get the dates of the server', async () => {
  const changed = { ...listed('b', 'b-2'), path: 'Work/b.md' };
  const made = listed('c');
  const { ports } = device({
    readDevice: async () => [
      onDevice('a'),
      onDevice('b', 'b-2'),
      onDevice('c'),
      onDevice('mine', null),
    ],
    readNewest: async () => ({ files: [made, changed], nextCursor: 'more' }),
  });
  assert.deepEqual(await refreshList(list, since, ports), {
    files: [listed('a'), changed, made],
    cursor: '2',
  });
});

await test('a note that the device does not hold leaves the list', async () => {
  const { ports, asked } = device({ readDevice: async () => [onDevice('a')] });
  assert.deepEqual((await refreshList(list, since, ports))?.files, [
    listed('a'),
  ]);
  assert.deepEqual(asked, []);
});

await test('a note whose work waits on this device asks the server for nothing', async () => {
  const restored = { ...onDevice('c', 'c-2'), localHeadRevisionId: 'c-3' };
  const { ports, asked } = device({
    readDevice: async () => [onDevice('a'), onDevice('b'), restored],
  });
  assert.deepEqual(await refreshList(list, since, ports), {
    ...list,
    cursor: '2',
  });
  assert.deepEqual(asked, []);
});

await test('a changed note that the newest notes do not explain needs the full list', async () => {
  const { ports } = device({
    readDevice: async () => [onDevice('a'), onDevice('b', 'b-0')],
    readNewest: async () => ({ files: [listed('a')], nextCursor: null }),
  });
  assert.equal(await refreshList(list, since, ports), null);
});

await test('many changed notes need the full list and no other read', async () => {
  const { ports, asked } = device({
    readDevice: async () =>
      Array.from({ length: 401 }, (_, index) => onDevice(`n${String(index)}`)),
  });
  assert.equal(await refreshList(list, since, ports), null);
  assert.deepEqual(asked, []);
});

await test('a workspace with no position in the feed needs the full list', async () => {
  const { ports } = device({ readCursor: async () => null });
  assert.equal(await refreshList(list, since, ports), null);
});
