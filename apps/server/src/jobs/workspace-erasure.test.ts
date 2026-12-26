/** Checks that a failed erase batch is a failed maintenance run. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OperationalError,
  type WorkspaceErasureStore,
} from '@tidynotebook/core';
import { createLogger, type LogRecord } from '@tidynotebook/logging';
import { runMaintenanceJob } from './maintenance-run.ts';
import {
  createWorkspaceErasure,
  WorkspaceErasureFailedError,
} from './workspace-erasure.ts';

function storeWith(batch: () => Promise<boolean>): WorkspaceErasureStore {
  let erased = false;
  return {
    erasureQueue: () =>
      Promise.resolve({
        nextWorkspaceId: erased ? null : 'a',
        queued: erased ? 0 : 1,
        oldestRequestedAt: erased ? null : new Date(),
      }),
    eraseWorkspaceBatch: async () => {
      erased = await batch();
      return erased;
    },
    noteErasureFailure: () => Promise.resolve(1),
  };
}

async function run(store: WorkspaceErasureStore): Promise<string[]> {
  const events: string[] = [];
  const logger = createLogger({
    write(record: LogRecord) {
      events.push(String(record['event']));
    },
  });
  const failures: unknown[] = [];
  await runMaintenanceJob(
    'workspace-erasure',
    async (work) => {
      await work();
      return true;
    },
    createWorkspaceErasure(store, logger),
    logger,
    () => false,
    {
      failed: (failure) => failures.push(failure),
      succeeded: () => undefined,
    },
  );
  if (events.includes('maintenance.failed')) {
    assert.equal(failures.length, 1);
    assert.ok(failures[0] instanceof WorkspaceErasureFailedError);
  }
  return events;
}

await test('a failed erase batch logs a failure and no completion', async () => {
  const events = await run(storeWith(() => Promise.reject(new Error('x'))));
  assert.deepEqual(events, [
    'workspace.erasure.failed',
    'workspace.erasure.queue',
    'maintenance.failed',
  ]);
});

await test('a failed erase batch tells whether the database was away', async () => {
  const logger = createLogger({ write: () => undefined });
  for (const [failure, outage] of [
    [new OperationalError('unavailable', 'x'), true],
    [new OperationalError('unexpected', 'x'), false],
  ] as const) {
    const store = storeWith(() => Promise.reject(failure));
    await assert.rejects(createWorkspaceErasure(store, logger)(), { outage });
  }
});

await test('an erase run that finishes logs its completion', async () => {
  const events = await run(storeWith(() => Promise.resolve(true)));
  assert.deepEqual(events, [
    'workspace.erasure.queue',
    'maintenance.completed',
  ]);
});
