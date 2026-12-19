import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addressOf,
  assertOwnDatabase,
  databaseOf,
  type Registration,
} from './dev/worktree.ts';

const free = () => Promise.resolve(true);

await test('each worktree gets a host name and ports of its own, and keeps them', async () => {
  const registrations: Registration[] = [];
  for (let index = 0; index < 200; index += 1)
    registrations.push(
      await addressOf(`/work/${String(index)}/fix-ui`, registrations, free),
    );
  assert.equal(registrations[0]?.host, 'fix-ui.localhost');
  assert.equal(new Set(registrations.map((one) => one.host)).size, 200);
  assert.equal(new Set(registrations.map((one) => one.port)).size, 200);
  for (const one of registrations)
    assert.deepEqual(await addressOf(one.worktree, registrations, free), one);
  await assert.rejects(
    addressOf('/work/one-more', registrations, free),
    /No port is free/,
  );
});

await test('a worktree moves when another program holds a port, and keeps its host name', async () => {
  const before = await addressOf('/work/fix-ui', [], free);
  const after = await addressOf('/work/fix-ui', [before], (port) =>
    Promise.resolve(port !== before.port + 1),
  );
  assert.equal(after.host, before.host);
  assert.notEqual(after.port, before.port);
});

await test('reset refuses a database that it did not make for this worktree', async () => {
  const own = await addressOf('/work/fix-ui', [], free);
  const name = databaseOf('/work/fix-ui');
  assertOwnDatabase('/work/fix-ui', { name, registration: own });
  for (const database of [
    { name, registration: null },
    { name, registration: { ...own, worktree: '/work/other' } },
    { name: databaseOf('/work/other'), registration: own },
    { name: 'notesapp', registration: own },
  ])
    assert.throws(
      () => assertOwnDatabase('/work/fix-ui', database),
      /so it stays/,
    );
  assert.ok(databaseOf(`/work/${'long-name-'.repeat(20)}`).length <= 63);
});
