/** Checks the records of one run of a maintenance job. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createLogger,
  type Logger,
  type LogRecord,
} from '@tidynotebook/logging';
import { runMaintenanceJob } from './maintenance-run.ts';

function recorded(): { readonly events: string[]; readonly logger: Logger } {
  const events: string[] = [];
  const logger = createLogger({
    write(record: LogRecord) {
      events.push(String(record['event']));
    },
  });
  return { events, logger };
}

const takeLock = async (run: () => Promise<void>): Promise<boolean> => {
  await run();
  return true;
};

for (const job of ['sync', 'workspace-erasure'] as const) {
  await test(`a ${job} run that takes the lock reports its completion`, async () => {
    const { events, logger } = recorded();
    let ran = 0;
    await runMaintenanceJob(
      job,
      takeLock,
      async () => {
        ran += 1;
      },
      logger,
      () => false,
    );
    assert.equal(ran, 1);
    assert.deepEqual(events, ['maintenance.completed']);
  });

  await test(`a ${job} run whose lock another replica holds reports nothing`, async () => {
    const { events, logger } = recorded();
    let ran = 0;
    await runMaintenanceJob(
      job,
      async () => false,
      async () => {
        ran += 1;
      },
      logger,
      () => false,
    );
    assert.equal(ran, 0);
    assert.deepEqual(events, []);
  });
}

await test('only a run that did its work tells of a success', async () => {
  const { logger } = recorded();
  let successes = 0;
  const outcome = {
    failed: () => assert.fail('no failure'),
    succeeded: () => {
      successes += 1;
    },
  };
  const none = async () => undefined;
  const live = () => false;
  await runMaintenanceJob(
    'sync',
    async () => false,
    none,
    logger,
    live,
    outcome,
  );
  assert.equal(successes, 0);
  await runMaintenanceJob('sync', takeLock, none, logger, live, outcome);
  assert.equal(successes, 1);
});

await test('a failed run reports the failure and passes it on', async () => {
  const { events, logger } = recorded();
  const failures: unknown[] = [];
  const failure = new Error('job failed');
  await runMaintenanceJob(
    'objects',
    takeLock,
    async () => {
      throw failure;
    },
    logger,
    () => false,
    {
      failed: (reported) => failures.push(reported),
      succeeded: () => assert.fail('no success'),
    },
  );
  assert.deepEqual(events, ['maintenance.failed']);
  assert.deepEqual(failures, [failure]);
});

await test('a stop during the lock wait gives no work and no completion', async () => {
  const { events, logger } = recorded();
  let stopped = false;
  let ran = 0;
  await runMaintenanceJob(
    'workspace-erasure',
    async (run) => {
      stopped = true;
      await run();
      return true;
    },
    async () => {
      ran += 1;
    },
    logger,
    () => stopped,
  );
  assert.equal(ran, 0);
  assert.deepEqual(events, []);
});
