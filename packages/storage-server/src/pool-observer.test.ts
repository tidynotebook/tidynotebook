import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import test from 'node:test';
import { openPool } from './pool.ts';
import {
  checkoutOutcome,
  endsWithCommit,
  isWriteStatement,
  poolStats,
  queryFaultKind,
  queryVerb,
  setPoolObserver,
  takeCheckoutWindows,
} from './pool-observer.ts';

await test('a query reports its first keyword and never its text', () => {
  assert.equal(queryVerb('  SELECT note_text FROM notes'), 'select');
  assert.equal(
    queryVerb({ text: 'with x as (select 1) select * from x' }),
    'with',
  );
  assert.equal(queryVerb('vacuum notes'), 'other');
  assert.equal(queryVerb(42), 'other');
});

await test('a COMMIT or a batch that ends with one is a commit', () => {
  assert.equal(endsWithCommit('commit'), true);
  assert.equal(endsWithCommit({ text: 'select 1; COMMIT;' }), true);
  assert.equal(endsWithCommit('commit; select 1'), false);
  assert.equal(endsWithCommit('select committed from notes'), false);
  assert.equal(endsWithCommit(42), false);
});

await test('a write is an INSERT, UPDATE, DELETE or MERGE, or a call of a writing function', () => {
  assert.equal(isWriteStatement('insert into notes (id) values ($1)'), true);
  assert.equal(
    isWriteStatement({ text: 'UPDATE ONLY notes AS n SET x = 1' }),
    true,
  );
  assert.equal(isWriteStatement('delete from notes where id = $1'), true);
  assert.equal(isWriteStatement('merge into notes using x on true'), true);
  assert.equal(isWriteStatement('select notesapp_prune_streams()'), true);
  assert.equal(isWriteStatement('select NOTESAPP_RENEW_STREAM($1)'), true);
  assert.equal(isWriteStatement('select notesapp_has_account()'), false);
  assert.equal(isWriteStatement('select id from notes for update'), false);
  assert.equal(isWriteStatement('select deleted_at from notes'), false);
  assert.equal(isWriteStatement(42), false);
});

await test('a fault kind names the SQLSTATE class of an alert', () => {
  assert.equal(
    queryFaultKind({ code: '57014' }, false, false),
    'statement_timeout',
  );
  assert.equal(queryFaultKind({ code: '55P03' }, false, false), 'lock_timeout');
  assert.equal(queryFaultKind({ code: '40P01' }, false, false), 'deadlock');
  assert.equal(
    queryFaultKind({ code: '40001' }, false, false),
    'serialization',
  );
  assert.equal(queryFaultKind(new Error('x'), true, false), 'connection');
  assert.equal(
    queryFaultKind({ code: '57014' }, false, true),
    'client_deadline',
  );
  assert.equal(queryFaultKind(new Error('x'), false, false), 'other');
});

await test('an open pool reports its counts and a failed checkout', async () => {
  const checkouts: { pool: string; outcome: string }[] = [];
  setPoolObserver({
    checkout: (pool, _waitMs, outcome) => checkouts.push({ pool, outcome }),
    queryStart: () => () => {},
  });
  const pool = openPool({
    connectionString: 'postgresql://nobody@127.0.0.1:1/none',
    poolName: 'identity',
    max: 3,
    connectionTimeoutMillis: 500,
  });
  try {
    assert.deepEqual(
      poolStats().find((stats) => stats.name === 'identity'),
      { name: 'identity', max: 3, total: 0, idle: 0, waiting: 0 },
    );
    takeCheckoutWindows();
    await assert.rejects(pool.query('select 1'));
    assert.deepEqual(checkouts, [
      { pool: 'identity', outcome: 'connect_error' },
    ]);
    const [window] = takeCheckoutWindows();
    assert.ok(window);
    assert.equal(window.name, 'identity');
    assert.equal(window.checkouts, 1);
    assert.equal(window.queued, 0);
    assert.equal(window.failures, 1);
  } finally {
    setPoolObserver(null);
    await pool.end();
  }
  assert.equal(
    poolStats().some((stats) => stats.name === 'identity'),
    false,
  );
});

await test('a full pool names a queue timeout apart from a connect timeout', async () => {
  // A server that accepts a connection and never answers holds the one
  // client in its startup, so the second checkout waits in the queue.
  const sockets = new Set<Socket>();
  const server = createServer((socket) => sockets.add(socket));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  const outcomes: string[] = [];
  setPoolObserver({
    checkout: (_pool, _waitMs, outcome) => outcomes.push(outcome),
    queryStart: () => () => {},
  });
  const pool = openPool({
    connectionString: `postgresql://nobody@127.0.0.1:${address.port}/none`,
    poolName: 'coordination',
    max: 1,
    connectionTimeoutMillis: 300,
  });
  try {
    takeCheckoutWindows();
    const first = pool.connect();
    const second = pool.connect();
    await Promise.allSettled([first, second]);
    assert.deepEqual(outcomes.toSorted(), ['connect_timeout', 'queue_timeout']);
    const [window] = takeCheckoutWindows();
    assert.ok(window);
    assert.equal(window.checkouts, 2);
    assert.equal(window.queued, 1);
    assert.equal(window.failures, 2);
    assert.ok(window.waitMaxMs >= 250);
    assert.deepEqual(takeCheckoutWindows(), []);
  } finally {
    setPoolObserver(null);
    await pool.end();
    for (const socket of sockets) socket.destroy();
    server.close();
  }
});

await test('a checkout outcome reads the two pg-pool timeout messages', () => {
  assert.equal(
    checkoutOutcome(new Error('timeout exceeded when trying to connect')),
    'queue_timeout',
  );
  assert.equal(
    checkoutOutcome(
      new Error('Connection terminated due to connection timeout'),
    ),
    'connect_timeout',
  );
  assert.equal(checkoutOutcome(new Error('ECONNREFUSED')), 'connect_error');
  assert.equal(checkoutOutcome('x'), 'connect_error');
});
