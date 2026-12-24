import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { isOperationalError } from '@tidynotebook/core';
import { writeTurn } from './write-turns.ts';

const settle = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

await test('the writes of one workspace run one after the other, in order', async () => {
  const workspaceId = randomUUID();
  const order: string[] = [];
  const write = async (name: string) => {
    const end = await writeTurn(workspaceId);
    order.push(`${name} starts`);
    await settle();
    order.push(`${name} ends`);
    end();
  };
  await Promise.all([write('first'), write('second'), write('third')]);
  assert.deepEqual(order, [
    'first starts',
    'first ends',
    'second starts',
    'second ends',
    'third starts',
    'third ends',
  ]);
});

await test('a write does not wait for another workspace', async () => {
  const endOther = await writeTurn(randomUUID());
  const end = await writeTurn(randomUUID());
  end();
  endOther();
});

await test('a write that waits too long is refused, and the next one still runs', async () => {
  const workspaceId = randomUUID();
  const endFirst = await writeTurn(workspaceId);
  const late = writeTurn(workspaceId, 5);
  const next = writeTurn(workspaceId, 60_000);
  await assert.rejects(
    late,
    (error) => isOperationalError(error) && error.kind === 'capacity',
  );
  endFirst();
  const endNext = await next;
  endNext();
  const endLast = await writeTurn(workspaceId, 5);
  endLast();
});
