import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalStorageError } from '@tidynotebook/sync';
import { showAccount } from '../../app/shown-account.ts';
import { restoreNote } from './restore-note.ts';

const show = (accountId: string) =>
  showAccount({ accountId, confirmed: true, recheck: () => undefined });
show('me');

/** Runs a restore, and counts what reached the server. */
async function restored(
  restoreFile: () => Promise<null>,
  statuses: readonly number[] = [],
  whileWaiting = () => {},
) {
  const sent: string[] = [];
  let time = 0;
  const outcome = await restoreNote(
    {
      store: { deviceId: 'device', restoreFile },
      accountId: 'me',
      workspaceId: 'area',
    },
    'note',
    {
      send: async (...request) => {
        const status = statuses[sent.length] ?? 200;
        sent.push(request.join(' '));
        return { done: status === 200, status, error: undefined };
      },
      now: () => time,
      wait: async (ms) => {
        time += ms;
        whileWaiting();
      },
    },
  );
  return { ok: outcome.ok, sent, message: outcome.ok ? '' : outcome.message };
}

const absent = () => Promise.reject(new LocalStorageError('stale', 'absent'));

await test('a note on this device comes back with no request', async () => {
  const { ok, sent } = await restored(async () => null);
  assert.deepEqual([ok, sent], [true, []]);
});

await test('the server restores a note that this device lacks, after its deletion arrives', async () => {
  const { ok, sent } = await restored(absent, [404, 404]);
  assert.equal(ok, true);
  assert.deepEqual(sent, Array(3).fill('area note device'));
});

await test('with no connection, the message says why the note stays in Trash', async () => {
  const { ok, sent, message } = await restored(absent, [0]);
  assert.deepEqual([ok, sent.length], [false, 1]);
  assert.match(message, /not on this device/);
});

await test('a write that fails here does not go to the server', async () => {
  const { ok, sent, message } = await restored(() =>
    Promise.reject(new LocalStorageError('quota', 'full')),
  );
  assert.deepEqual([ok, sent], [false, []]);
  assert.match(message, /Free device space/);
});

await test('a restore stops when its account leaves the page', async (t) => {
  t.after(() => show('me'));
  const { ok, sent } = await restored(absent, [404, 200], () => show('other'));
  assert.deepEqual([ok, sent.length], [false, 1]);
});
