import assert from 'node:assert/strict';
import test from 'node:test';
import type { AcceptedChangeset } from '@tidynotebook/core';
import { FakeStore } from '../test-data/fake-store.ts';
import { acknowledgeBatch, appAccessNews } from './held-saves.ts';
import type { SyncContext } from './queue.ts';

const revisionAt = (fileId: string, path: string) => ({
  revisionId: `${fileId} ${path}`,
  fileId,
  parents: [],
  path,
  deleted: false,
  digest: '',
  size: 0,
  actorAccountId: 'me',
  serverTime: '2026-12-25T10:00:00.000Z',
  message: null,
  epoch: 1,
  acceptedState: null,
  merged: false,
});

const answer: AcceptedChangeset = {
  mutationId: 'move',
  revisionIds: [],
  cursor: '1',
  revisions: [
    revisionAt('one', 'New/one.md'),
    revisionAt('one', 'Open/one.md'),
    revisionAt('two', 'Next/two.md'),
  ],
  superseded: [],
  appAccess: { openedFileIds: ['one'], markedFolders: ['Next'] },
};
const news = {
  opened: [{ fileId: 'one', path: 'Open/one.md' }],
  markedFolders: ['Next'],
};

await test('the news of an answer has the last path of each file', () => {
  assert.deepEqual(appAccessNews(answer), news);
  const { appAccess: _none, ...older } = answer;
  assert.equal(appAccessNews(older), null);
});

await test('the news comes before the queue drops the saves', async () => {
  const steps: unknown[] = [];
  const store = Object.assign(new FakeStore(), {
    acknowledge: () => {
      steps.push('dropped');
      return Promise.resolve();
    },
  });
  const ctx: SyncContext = {
    signal: new AbortController().signal,
    sleep: () => Promise.resolve(),
    random: () => 0,
    id: () => 'id',
    announce: (notice) => {
      if (notice.kind === 'app-access') steps.push(notice.news);
    },
  };
  const body = {
    workspaceId: 'area',
    mutationId: 'move',
    deviceId: 'device',
    expectedHeads: {},
    revisions: [],
  };
  await acknowledgeBatch(store, 'me', ctx, body, [], answer);
  assert.deepEqual(steps, [news, 'dropped']);
});
