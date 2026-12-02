import assert from 'node:assert/strict';
import test from 'node:test';
import { claimSyncTab } from './sync-tab.ts';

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
    claimSyncTab('stored', take, () => 'new-original'),
    claimSyncTab('stored', take, () => 'new-copy'),
  ]);
  assert.equal(original.id, 'stored');
  assert.equal(copy.id, 'new-copy');

  original.release();
  const restored = await claimSyncTab(original.id, take, () => 'unused');
  assert.equal(restored.id, original.id);
  assert.deepEqual(held, new Set([original.id, copy.id]));
  restored.release();
  copy.release();
});
