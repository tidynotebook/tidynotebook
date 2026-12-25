import assert from 'node:assert/strict';
import test from 'node:test';
import { configureClient, type Workspace } from '@tidynotebook/api-client';
import { recoveryText, recoveryWords } from '../app/recovery-text.ts';
import { showAccount } from '../app/shown-account.ts';
import { noteLeaving, recoverWorkspaceAccess } from './workspace-recovery.ts';

const store = {
  workspaceAccessCopies: () => Promise.resolve([]),
  clearWorkspaceAccess: () => Promise.resolve(true),
  listHeldPaths: () => Promise.resolve([]),
};
const club: Workspace = {
  workspaceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Bike club',
  role: 'editor',
  personal: false,
};

const messageAfterLoss = async (): Promise<string | undefined> =>
  (
    await recoverWorkspaceAccess(
      store,
      'account',
      club,
      [],
      true,
      recoveryText,
      recoveryWords,
    )
  )?.message;

await test('a person who leaves a workspace reads that they left', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  noteLeaving(club.workspaceId);
  assert.equal(await messageAfterLoss(), 'You left Bike club.');
  assert.equal(
    await messageAfterLoss(),
    'You left Bike club.',
    'two list answers can report one loss',
  );
  t.mock.timers.tick(60_000);
  assert.equal(
    await messageAfterLoss(),
    'You no longer have access to Bike club.',
    'a later loss of the same workspace is not their own act',
  );
});

await test('a leave that failed leaves no mark', async () => {
  noteLeaving(club.workspaceId)();
  assert.equal(
    await messageAfterLoss(),
    'You no longer have access to Bike club.',
  );
});

await test('no workspace is made for text of an account that left the page', async (t) => {
  configureClient('https://notes.invalid', undefined);
  t.after(() => showAccount(null));
  const send = t.mock.method(globalThis, 'fetch', () =>
    Promise.reject(new TypeError('No request may leave.')),
  );
  showAccount({ accountId: 'other', confirmed: true, recheck: () => {} });
  const copy = { identity: 'note', path: 'Plan.md', text: 'Text.' };
  await assert.rejects(
    recoverWorkspaceAccess(
      { ...store, workspaceAccessCopies: () => Promise.resolve([copy]) },
      'account',
      club,
      [],
      true,
      recoveryText,
      recoveryWords,
    ),
    /The account left this page/,
  );
  assert.equal(send.mock.callCount(), 0);
});

await test('a waiting task change becomes a note that a person can read', async () => {
  const written: string[] = [];
  const home = { ...club, workspaceId: 'home', name: 'Personal' };
  await recoverWorkspaceAccess(
    {
      ...store,
      workspaceAccessCopies: () =>
        Promise.resolve([
          {
            identity: 'one',
            path: 'Call the bank',
            text: '{}',
            task: {
              operation: 'createTask',
              body: {
                mutationId: 'create',
                deviceId: 'device',
                id: 'task',
                occurrenceId: 'occurrence',
                position: 'a',
                title: 'Call the bank',
                description: 'Ask for a card',
                due: { date: '2026-12-25', time: '09:00' },
              },
            },
          },
          { identity: 'two', path: 'Plan.md', text: 'My words' },
        ]),
    },
    'account',
    club,
    [home],
    true,
    recoveryText,
    recoveryWords,
    (draft) => {
      written.push(draft.text);
      return Promise.resolve(draft.path);
    },
  );
  assert.deepEqual(written, [
    'Task: Call the bank\n\nDescription: Ask for a card\n\nDeadline: Fri 25 Dec, 09:00',
    'My words',
  ]);
});
