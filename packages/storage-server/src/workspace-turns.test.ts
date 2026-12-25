import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorkspaceTurns } from './workspace-turns.ts';

void test('the tags go first, and the other work gets one batch in five', async () => {
  const turns = createWorkspaceTurns(0);
  const order: string[] = [];
  const work = (kind: string, workspace: string, batches: number) =>
    turns.join(kind, workspace, 10, () => {
      let left = batches;
      return () => {
        order.push(workspace);
        left -= 1;
        return Promise.resolve(left > 0);
      };
    });
  await Promise.all([
    work('notes', 'a', 3),
    work('notes', 'b', 2),
    work('tags', 'T', 7),
    work('tags', 'U', 2),
  ]);
  // The first batch starts before the tags wait.
  assert.equal(order.join(''), 'aTUTUbTTTTaTba');
});

void test('one failed batch ends only its own work', async () => {
  const turns = createWorkspaceTurns(0);
  let done = 0;
  const failed = turns.join('notes', 'a', 10, () => () => {
    return Promise.reject(new Error('fault'));
  });
  const other = turns.join('notes', 'b', 10, () => () => {
    done += 1;
    return Promise.resolve(done < 3);
  });
  assert.ok(failed);
  await assert.rejects(failed, /fault/);
  await other;
  assert.equal(done, 3);
});
