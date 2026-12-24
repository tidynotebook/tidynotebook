import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test, { type TestContext } from 'node:test';
import pg from 'pg';
import { openLiveRelay } from './live-relay.ts';

/** A relay over one false session, which answers a query when told to. */
async function openRelay(t: TestContext) {
  const statements: { name: string; settle: (error?: Error) => void }[] = [];
  let ended = 0;
  let resets = 0;
  const session = Object.assign(new EventEmitter(), {
    query(text: string) {
      const name = /listen|try_advisory_lock|advisory_unlock/.exec(text)?.[0];
      const { promise, resolve, reject } = Promise.withResolvers<{
        rows: { held: boolean }[];
      }>();
      const settle = (error?: Error) => {
        if (error === undefined) resolve({ rows: [{ held: true }] });
        else reject(error);
      };
      if (name === 'listen') settle();
      else statements.push({ name: name ?? text, settle });
      return promise;
    },
    release: () => {
      ended += 1;
    },
  });
  t.mock.method(pg.Pool.prototype, 'connect', () => Promise.resolve(session));
  const relay = openLiveRelay(
    'postgres://test:test@127.0.0.1/test',
    { seal: (value) => value, open: (value) => value },
    () => {},
    () => {
      resets += 1;
    },
  );
  t.after(() => relay.close());
  relay.start();
  while (!relay.listening()) await turn();
  return {
    relay,
    settle: async (error?: Error) => {
      statements.at(-1)?.settle(error);
      await turn();
    },
    sent: () => statements.map(({ name }) => name),
    ended: () => ended,
    resets: () => resets,
  };
}

const turn = () => new Promise((resolve) => setImmediate(resolve));
const failure = new Error('The statement was cancelled.');

await test('a room lock that fails is given back before the next try', async (t) => {
  const { relay, settle, sent, ended, resets } = await openRelay(t);
  const first = relay.acquire('room');
  const refused = assert.rejects(first, failure);
  await settle(failure);
  assert.deepEqual(sent(), ['try_advisory_lock', 'advisory_unlock']);

  const joined = assert.rejects(relay.acquire('room'), failure);
  assert.equal(sent().length, 2);
  await settle();
  await Promise.all([refused, joined]);
  assert.equal(relay.owns('room'), false);
  assert.equal(relay.listening(), true);

  const next = relay.acquire('room');
  await settle();
  assert.equal(await next, true);
  assert.deepEqual(sent(), [
    'try_advisory_lock',
    'advisory_unlock',
    'try_advisory_lock',
  ]);
  assert.deepEqual([ended(), resets()], [0, 0]);
});

await test('the session ends when a room lock cannot be given back', async (t) => {
  const { relay, settle, ended, resets } = await openRelay(t);
  const refused = assert.rejects(relay.acquire('room'), failure);
  await settle(failure);
  await settle(failure);
  await refused;
  assert.equal(relay.listening(), false);
  assert.deepEqual([ended(), resets()], [1, 1]);
});
