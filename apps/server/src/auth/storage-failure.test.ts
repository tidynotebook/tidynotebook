/** A sign-in that the database stops names what failed, and only in a report. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { DBAdapter } from '@better-auth/core/db/adapter';
import { OperationalError } from '@tidynotebook/core';
import { classifyError } from '../plugins/problem.ts';
import { scrubEvent } from '../telemetry/scrub.ts';
import {
  answerDatabaseFailures,
  authStorageFailure,
  guardAuthDatabase,
  requireDatabase,
} from './storage-failure.ts';

const content = 'person@example.com';
const titleOf = (error: unknown) =>
  scrubEvent(
    { exception: { values: [{ type: 'Error', value: content }] } },
    error,
  ).exception.values[0]?.value;

const failures = [
  [
    new OperationalError('unavailable', content, { fault: 'checkout_timeout' }),
    'checkout_timeout',
  ],
  [
    new OperationalError('unavailable', content, { fault: 'connection_lost' }),
    'connection_lost',
  ],
  [{ code: '57P03', detail: content }, '57P03'],
  [{ code: '08006', detail: content }, '08006'],
] as const;

async function failureOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  return assert.fail('no failure');
}

/** One query of the library that fails with `failure`. */
const query = (failure: unknown) => {
  const fail = () => Promise.reject(failure);
  const adapter: DBAdapter = {
    id: 'failing',
    create: fail,
    findOne: fail,
    findMany: fail,
    count: fail,
    update: fail,
    updateMany: fail,
    delete: fail,
    deleteMany: fail,
    consumeOne: fail,
    incrementOne: fail,
    transaction: fail,
  };
  const open = guardAuthDatabase<null>(() => adapter);
  return () => open(null).findOne({ model: 'session', where: [] });
};

await test('each failure of the sign-in storage keeps its own code', async () => {
  for (const [failure, code] of failures) {
    const read = query(failure);
    const ignored = () => read().catch(() => undefined);
    const auth = answerDatabaseFailures(
      { handler: (_request: Request) => ignored().then(() => new Response()) },
      '/oauth2/',
    );
    for (const error of [
      authStorageFailure(failure),
      authStorageFailure(await failureOf(read)),
      await failureOf(() => requireDatabase(ignored)),
      await failureOf(() =>
        auth.handler(new Request('https://notes.example/oauth2/token')),
      ),
    ]) {
      assert.equal(titleOf(error), code);
      assert.equal(classifyError(error).code, 'storage_unavailable');
      assert.equal(classifyError(error).status, 503);
      assert.ok(error instanceof OperationalError);
      assert.equal(JSON.stringify(error).includes(content), false);
    }
  }
});

await test('the library gives the client the same answer for each failure', async () => {
  for (const [failure] of failures) {
    const error = await failureOf(query(failure));
    assert.deepEqual(JSON.parse(JSON.stringify(error)).body, {
      code: 'AUTH_STORAGE_UNAVAILABLE',
      message: 'Authentication storage is temporarily unavailable.',
    });
  }
  assert.equal(
    titleOf(authStorageFailure(new Response(null, { status: 503 }))),
    'auth_storage_unavailable',
  );
});
