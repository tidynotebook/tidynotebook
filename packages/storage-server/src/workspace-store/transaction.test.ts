import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import {
  OperationalError,
  verifyActor,
  type CollaborationTransaction,
  type TransactOptions,
  type WorkspaceTransaction,
} from '@tidynotebook/core';
import { membershipRepository } from './membership-repository.ts';
import { collaborationTransaction } from '../collaboration-store.ts';
import { accessOf } from '../identity-store/transactions.ts';
import { untilNextStatement } from '../pool.ts';
import {
  runTransaction,
  serializationAttempts,
  withSerializationRetry,
} from './transaction.ts';

const accountId = '0b6f9c9e-3f43-4d1a-9f0c-2f6f1f0a7b11';
const workspaceId = '5d2f7a34-8f0e-4a52-8c39-6f3d1a1f9e02';

function actor(readOnly = false) {
  const verified = verifyActor(
    accountId,
    [{ workspaceId, actions: ['read'] }],
    readOnly ? { readOnly: true } : {},
  );
  assert.ok(verified.ok);
  return verified.value;
}

/** A connection that records each message and answers the role as its last row. */
function connection(role: string | null | undefined) {
  const messages: string[] = [];
  const client = new pg.Client();
  const query = (input: unknown): Promise<unknown> => {
    const text: unknown =
      typeof input === 'string'
        ? input
        : input !== null && typeof input === 'object'
          ? Reflect.get(input, 'text')
          : undefined;
    assert.ok(typeof text === 'string');
    messages.push(text);
    const rows = role === undefined ? [] : [{ role }];
    return Promise.resolve(
      text.includes(';')
        ? [{ rows: [] }, { rows }]
        : { rows: [{ role: 'viewer' }] },
    );
  };
  const pooled: pg.PoolClient = Object.assign(client, {
    query,
    release: () => {},
  });
  return { messages, pooled };
}

function open(
  role: string | null | undefined,
  options: TransactOptions,
  reads = 1,
  who = actor(),
) {
  const { messages, pooled } = connection(role);
  const answer = runTransaction(
    pooled,
    who,
    workspaceId,
    async (repository: Pick<WorkspaceTransaction, 'role'>) => {
      const roles = [];
      for (let index = 0; index < reads; index += 1)
        roles.push(await repository.role());
      return roles;
    },
    options,
    (client, _db, _actor, boundWorkspace, opening) =>
      membershipRepository({
        client,
        workspaceId: boundWorkspace,
        ...opening,
      }),
  );
  return { messages, answer };
}

await test('a write opens in one message, and reads the role after the lock', async () => {
  const { messages, answer } = open('editor', {});
  assert.deepEqual(await answer, ['editor']);
  assert.equal(messages.length, 2);
  const statements = (messages[0] ?? '').split('; ');
  assert.equal(statements[0], 'begin');
  assert.match(
    statements[1] ?? '',
    new RegExp(`'notesapp.account_id', '${accountId}', true`),
  );
  assert.match(statements[2] ?? '', /^select pg_advisory_xact_lock/);
  assert.match(statements[3] ?? '', /notesapp_member_role/);
  assert.equal(statements.length, 4);
  assert.match(messages[1] ?? '', /commit$/);
});

await test('a read-only transaction takes no workspace lock', async () => {
  const { messages, answer } = open('viewer', { readOnly: true });
  assert.deepEqual(await answer, ['viewer']);
  assert.match(messages[0] ?? '', /^begin read only; /);
  assert.ok(messages.every((text) => !text.includes('advisory')));
});

await test('PostgreSQL refuses each write of a read-only actor, whatever the use case asks', async () => {
  const begin = async (options: TransactOptions) => {
    const { messages, answer } = open('owner', options, 1, actor(true));
    await answer;
    return (messages[0] ?? '').split('; ')[0];
  };
  assert.equal(await begin({}), 'begin read only');
  assert.match((await begin({ workload: 'changeset' })) ?? '', /read only$/);
  assert.equal(
    await begin({ isolation: 'repeatable-read' }),
    'begin isolation level repeatable read read only',
  );
  assert.equal(await begin({ readPoint: true }), 'begin');
  assert.equal(accessOf(actor(true)), 'read');
  assert.equal(accessOf(actor()), 'write');
  assert.equal(accessOf(null), 'write');
});

await test('the opening answers the role once, and a later check reads again', async () => {
  const { messages, answer } = open('editor', {}, 2);
  assert.deepEqual(await answer, ['editor', 'viewer']);
  assert.equal(messages.length, 3);
  assert.match(messages[1] ?? '', /notesapp_member_role/);
});

await test('an account with no membership gets no role', async () => {
  const { answer } = open(null, {});
  assert.deepEqual(await answer, [null]);
});

await test('an invisible workspace rolls back before the operation runs', async () => {
  const { messages, answer } = open(undefined, {});
  await assert.rejects(answer);
  assert.equal(messages.at(-1), 'rollback');
  assert.equal(messages.length, 2);
});

await test('a statement before the first role check discards the opening role', async () => {
  const { messages, pooled } = connection('owner');
  const role = await runTransaction(
    pooled,
    actor(),
    workspaceId,
    async (repository: Pick<WorkspaceTransaction, 'role'>) => {
      await pooled.query('update memberships set role = $1', ['viewer']);
      return repository.role();
    },
    {},
    (client, _db, _actor, boundWorkspace, opening) =>
      membershipRepository({
        client,
        workspaceId: boundWorkspace,
        ...opening,
      }),
  );
  assert.equal(role, 'viewer');
  assert.match(messages[2] ?? '', /notesapp_member_role/);
});

await test('a collaboration check takes the opening role without a statement', async () => {
  const { messages, pooled } = connection('owner');
  const tx = collaborationTransaction(
    pooled,
    workspaceId,
    untilNextStatement<string | null>(pooled, 'owner'),
  );
  assert.equal(await tx.role(), 'owner');
  assert.equal(messages.length, 0);
});

await test('a collaboration check after a change reads the role again', async () => {
  const changes = [
    (tx: CollaborationTransaction) =>
      tx.changeMember(accountId, 'viewer', false),
    (tx: CollaborationTransaction) => tx.answerInvite(workspaceId, true),
    (tx: CollaborationTransaction) => tx.seatPreview([], true),
  ];
  for (const change of changes) {
    const { messages, pooled } = connection('owner');
    const tx = collaborationTransaction(
      pooled,
      workspaceId,
      untilNextStatement<string | null>(pooled, 'owner'),
    );
    // The answer of the fake has no valid outcome, and only the order counts.
    await change(tx).catch(() => undefined);
    const before = messages.length;
    assert.ok(before > 0);
    await tx.role().catch(() => undefined);
    assert.equal(messages.length, before + 1);
    assert.match(messages.at(-1) ?? '', /notesapp_member_role/);
  }
});

await test('a serialization failure runs the transaction again, up to the bound', async () => {
  const failure = new OperationalError('serialization', 'again');
  let runs = 0;
  const value = await withSerializationRetry(() => {
    runs += 1;
    return runs < 3 ? Promise.reject(failure) : Promise.resolve('captured');
  });
  assert.equal(value, 'captured');
  assert.equal(runs, 3);

  runs = 0;
  await assert.rejects(
    withSerializationRetry(() => {
      runs += 1;
      return Promise.reject(failure);
    }),
    failure,
  );
  assert.equal(runs, serializationAttempts);
});

await test('another failure does not run the transaction again', async () => {
  for (const failure of [
    new OperationalError('timeout', 'late'),
    new OperationalError('unavailable', 'gone'),
    new Error('a defect'),
  ]) {
    let runs = 0;
    await assert.rejects(
      withSerializationRetry(() => {
        runs += 1;
        return Promise.reject(failure);
      }),
      failure,
    );
    assert.equal(runs, 1);
  }
});

await test('a write that waits for its workspace holds no connection, and a read does not wait', async () => {
  let connections = 0;
  const pool = Object.assign(new pg.Pool(), {
    connect: () => {
      connections += 1;
      return Promise.resolve(connection('editor').pooled);
    },
  });
  const held = Promise.withResolvers<void>();
  const transact = (work: () => Promise<void>, options: TransactOptions) =>
    runTransaction(pool, actor(), workspaceId, work, options, () => null);
  const nothing = () => Promise.resolve();
  const first = transact(() => held.promise, {});
  const second = transact(nothing, {});
  await transact(nothing, { readOnly: true });
  assert.equal(connections, 2);
  held.resolve();
  await Promise.all([first, second]);
  assert.equal(connections, 3);
});

await test('a write with no connection gives its turn to the next one', async () => {
  const pool = Object.assign(new pg.Pool(), {
    connect: () => Promise.reject(new Error('no connection')),
  });
  for (let write = 0; write < 2; write += 1)
    await assert.rejects(
      runTransaction(
        pool,
        actor(),
        workspaceId,
        () => Promise.resolve(),
        {},
        () => null,
      ),
      OperationalError,
    );
});
