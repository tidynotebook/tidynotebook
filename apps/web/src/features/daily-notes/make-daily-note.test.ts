import assert from 'node:assert/strict';
import test from 'node:test';
import type { DailyNoteSettings } from '@tidynotebook/core';
import type { LocalFileSummary, LocalStore } from '@tidynotebook/sync';
import { dailyNoteProblems } from '../../lib/daily-note.ts';
import { localDailyNote } from './make-daily-note.ts';

const settings: DailyNoteSettings = {
  templateFileId: null,
  openOnStart: false,
  folder: 'Daily notes',
  format: 'YYYY-MM-DD',
};

function isStore(value: unknown): value is LocalStore {
  return typeof value === 'object';
}

function storeOf(files: readonly Partial<LocalFileSummary>[]) {
  const calls: string[] = [];
  const store: unknown = new Proxy(
    { listLocalFiles: () => Promise.resolve(files) },
    {
      get: (target, name) =>
        name === 'listLocalFiles'
          ? target.listLocalFiles
          : () => {
              calls.push(String(name));
              return Promise.reject(new Error('Not in this test.'));
            },
    },
  );
  assert.ok(isStore(store));
  return { calls, store };
}

const open = (store: LocalStore) =>
  localDailyNote(
    { store, accountId: 'a', workspaceId: 'w', readOnly: true },
    { year: 2026, month: 12, day: 21 },
    settings,
    'Daily notes/2026-12-21.md',
    null,
  );

await test('a person who can only read gets no new daily note', async () => {
  const { calls, store } = storeOf([]);
  assert.deepEqual(await open(store), { problem: dailyNoteProblems.readOnly });
  assert.deepEqual(calls, []);
});

await test('a person who can only read opens the daily note of a day', async () => {
  const { store } = storeOf([
    {
      kind: 'note',
      fileId: 'n',
      path: 'Daily notes/2026-12-21.md',
      deleted: false,
    },
  ]);
  assert.deepEqual(await open(store), { fileId: 'n', made: false });
});
