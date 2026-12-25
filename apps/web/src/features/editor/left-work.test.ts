import assert from 'node:assert/strict';
import test from 'node:test';
import { trackLeftWork } from './left-work.ts';

const settle = () => new Promise<void>((done) => setTimeout(done, 5));

type Shared = { unversioned: boolean; readonly saves: string[] };

/** One tab with the note open, over the store that all tabs share. */
function openTab(shared: Shared, id: string) {
  let run = (): void => {};
  const left = trackLeftWork<number>({
    note: { deleted: false },
    latest: () => ({
      accountId: 'me',
      workspaceId: 'area',
      fileId: 'note',
      readOnly: false,
      store: {
        readCachedNote: async () => {
          await settle();
          return {
            fileId: 'note',
            path: 'Plan.md',
            text: 'Text',
            deleted: false,
            sequence: 0,
            baseRevisionId: 'head',
            stale: false,
            acceptedText: null,
            acceptedPath: 'Plan.md',
            acceptedRevisionId: 'head',
            document: null,
            unversioned: shared.unversioned,
          };
        },
      },
    }),
    work: { frozen: () => false },
    timers: {
      defer: (next) => {
        run = next;
        return 1;
      },
      cancel: () => {},
    },
    changed: () => {},
    versions: {
      checkpoint: async () => {
        await settle();
        shared.saves.push(id);
        shared.unversioned = false;
        return true;
      },
    },
  });
  return { ...left, pass: () => run() };
}

await test('two tabs that stay open make one version of the words of a third', async () => {
  const shared: Shared = { unversioned: true, saves: [] };
  const tabs = [openTab(shared, 'first'), openTab(shared, 'second')];
  for (const tab of tabs) tab.heard();
  for (const tab of tabs) tab.pass();
  for (let turn = 0; turn < 10; turn += 1) await settle();
  assert.deepEqual(shared.saves, ['first']);
});

await test('a tab that closes while it waits for its turn makes no version', async () => {
  const shared: Shared = { unversioned: true, saves: [] };
  const tab = openTab(shared, 'only');
  tab.heard();
  tab.pass();
  tab.stop();
  for (let turn = 0; turn < 5; turn += 1) await settle();
  assert.deepEqual(shared.saves, []);
});
