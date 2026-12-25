import assert from 'node:assert/strict';
import test from 'node:test';
import type { Workspace } from '@tidynotebook/api-client';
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
  (await recoverWorkspaceAccess(store, 'account', club, [], true))?.message;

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
