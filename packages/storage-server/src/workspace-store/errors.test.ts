import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import test from 'node:test';
import { openPool } from '../pool.ts';
import {
  DatabaseFailure,
  domainFailure,
  isLockTimeout,
  operational,
  uuidLiteral,
} from './errors.ts';

await test('database connection failures are unavailable and keep no private detail', () => {
  for (const code of ['08000', '08006', '57P01', '57P02', '57P03']) {
    const driver = {
      code,
      detail: 'private detail',
      query: 'private statement',
      parameters: ['private parameter'],
    };
    for (const failure of [
      driver,
      new Error('private wrapper', { cause: driver }),
    ]) {
      const error = operational(failure);
      assert.equal(error.kind, 'unavailable', code);
      assert.ok(error.cause instanceof DatabaseFailure);
      assert.equal(error.cause.sqlState, code);
      assert.equal(JSON.stringify(error).includes('private'), false);
      assert.equal(error.message.includes('private'), false);
      assert.equal(error.cause.message.includes('private'), false);
    }
  }
});

await test('a database defect remains unexpected', () => {
  assert.equal(operational({ code: '42601' }).kind, 'unexpected');
  assert.equal(operational({ code: 'XX000' }).kind, 'unexpected');
  assert.equal(operational({ code: '23505' }).kind, 'unexpected');
});

await test('a stored revision identity is a refusal and not a defect', () => {
  assert.deepEqual(
    domainFailure(
      { code: '23505', constraint: 'revisions_workspace_id_id_pk' },
      ['file'],
    ),
    { ok: false, error: { code: 'invalid_graph', fileIds: ['file'] } },
  );
});

await test('database capacity failures have their own class', () => {
  assert.equal(operational({ code: '53300' }).kind, 'capacity');
});

await test('database lock and statement timeouts keep their timeout class', () => {
  assert.equal(operational({ code: '55P03' }).kind, 'timeout');
  assert.equal(operational({ code: '57014' }).kind, 'timeout');
});

await test('a lock wait timeout stays readable after the store wraps it', () => {
  const driver = { code: '55P03', detail: 'private detail' };
  assert.equal(isLockTimeout(driver), true);
  assert.equal(isLockTimeout(operational(driver)), true);
  assert.equal(isLockTimeout(operational({ code: '57014' })), false);
  assert.equal(isLockTimeout(new Error('down')), false);
});

await test('only an identifier becomes a SQL literal', () => {
  const id = '0b6f9c9e-3f43-4d1a-9f0c-2f6f1f0a7b11';
  assert.equal(uuidLiteral(id, 'the account'), `'${id}'`);
  for (const value of ['', "' or true --", `${id}'`, `${id}\n`, `'${id}'`])
    assert.throws(() => uuidLiteral(value, 'the account'), value);
});

await test('a full pool and a server that does not answer are two faults', async (t) => {
  const server = createServer(() => undefined);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  const pool = openPool({
    host: '127.0.0.1',
    port: address.port,
    max: 1,
    connectionTimeoutMillis: 50,
  });
  const failures = await Promise.allSettled([pool.connect(), pool.connect()]);
  assert.deepEqual(
    failures.map((answer) => {
      assert.ok(answer.status === 'rejected');
      const { kind, fault } = operational(answer.reason);
      return { kind, fault };
    }),
    [
      { kind: 'unavailable', fault: 'connect_timeout' },
      { kind: 'unavailable', fault: 'checkout_timeout' },
    ],
  );
  assert.equal(operational({ code: '42601' }).fault, null);
});
