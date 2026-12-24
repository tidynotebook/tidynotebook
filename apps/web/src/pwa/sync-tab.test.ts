import assert from 'node:assert/strict';
import test from 'node:test';
import { claimSyncTab, openTabCheck } from './sync-tab.ts';

await test('tabs with the same stored identity claim distinct IDs', async () => {
  const held = new Set<string>();
  const take = (id: string) => {
    if (held.has(id)) return Promise.resolve(null);
    held.add(id);
    return Promise.resolve(() => {
      held.delete(id);
    });
  };
  const [original, copy] = await Promise.all([
    claimSyncTab('stored', null, take, () => 'new-original'),
    claimSyncTab('stored', null, take, () => 'new-copy'),
  ]);
  assert.equal(original.id, 'stored');
  assert.equal(copy.id, 'new-copy');

  assert.ok(original.release);
  original.release();
  const restored = await claimSyncTab(null, original.id, take, () => 'unused');
  assert.equal(restored.id, original.id);
  assert.deepEqual(held, new Set([original.id, copy.id]));
  assert.ok(restored.release);
  assert.ok(copy.release);
  restored.release();
  copy.release();
});

await test('without a lock, a copied ID is ignored and a cached document keeps its own ID', async () => {
  const [original, copy] = await Promise.all([
    claimSyncTab('stored', null, null, () => 'original'),
    claimSyncTab('stored', null, null, () => 'copy'),
  ]);
  assert.equal(original.id, 'original');
  assert.equal(copy.id, 'copy');
  assert.equal(original.release, null);
  assert.equal(copy.release, null);
  const restored = await claimSyncTab(
    'stored',
    original.id,
    null,
    () => 'unused',
  );
  assert.equal(restored.id, original.id);
});

await test('a tab is open while the browser holds its lock', async () => {
  const names = ['notesapp-sync-tab:open', 'another-lock:gone'];
  const isOpen = openTabCheck({
    query: () =>
      Promise.resolve({
        held: names.map((name) => ({ name })),
        pending: [{ name: 'notesapp-sync-tab:waiting' }],
      }),
  });
  assert.ok(isOpen);
  assert.equal(await isOpen('open'), true);
  assert.equal(await isOpen('gone'), false);
  assert.equal(await isOpen('waiting'), false);
  assert.equal(openTabCheck(undefined), undefined);
});
