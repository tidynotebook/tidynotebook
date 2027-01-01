import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { OperationalError } from '@tidynotebook/core';
import { createLogger, type LogRecord } from '@tidynotebook/logging';
import { setTelemetry, telemetry } from '../telemetry.ts';
import { createJobFaults, createReminderFaults } from './job-faults.ts';
import { createMaintenanceRun } from './maintenance-run.ts';
import { WorkspaceErasureFailedError } from './workspace-erasure.ts';

const minute = 60_000;
const away = new OperationalError('unavailable', 'The database is away.');

function reports(t: TestContext): unknown[] {
  const found: unknown[] = [];
  setTelemetry({
    ...telemetry(),
    reportFault: (_error, context) => {
      found.push(context.jobName);
    },
  });
  t.after(() => {
    setTelemetry(null);
  });
  return found;
}

await test('a job reports a lasting outage, and any other fault at once', (t) => {
  const found = reports(t);
  let now = 0;
  const faults = createJobFaults(() => now);
  faults.failed('oauth-repeats', away);
  faults.failed('trials', { code: '57014' });
  faults.failed('workspace-erasure', new WorkspaceErasureFailedError(away));
  now = 2 * minute;
  faults.succeeded('oauth-repeats');
  now = 3 * minute;
  faults.failed('oauth-repeats', away);
  assert.deepEqual(found, []);
  faults.failed('workspace-erasure', new WorkspaceErasureFailedError(away));
  assert.deepEqual(found, ['workspace-erasure']);
  faults.failed('sync', new Error('broken'));
  assert.deepEqual(found, ['workspace-erasure', 'sync']);
});

for (const job of ['schedules', 'planner', 'sender'] as const)
  await test(`the ${job} job that never recovers is always reported`, (t) => {
    const found = reports(t);
    let now = 0;
    const events: unknown[] = [];
    const logger = createLogger({
      write: (record: LogRecord) => events.push(record['event']),
    });
    const failed = createReminderFaults(logger, () => now);
    for (; now < 3 * minute; now += 15_000) failed(job, away);
    assert.deepEqual(found, []);
    failed(job, away);
    assert.deepEqual(found, [job]);
    now += 120 * minute;
    failed(job, new Error('broken'));
    assert.deepEqual(found, [job, job]);
    assert.deepEqual(events, Array(14).fill('maintenance.failed'));
  });

await test('a stop or a run without the lock does not end the failures of a job', async (t) => {
  const found = reports(t);
  let now = 0;
  let locked = false;
  let stopped = false;
  const run = createMaintenanceRun(
    async (_job, work) => {
      if (locked) return false;
      await work();
      return true;
    },
    createLogger({ write: () => undefined }),
    () => stopped,
    () => now,
  );
  let fails = true;
  let failures = 0;
  const sync = () =>
    run(
      {
        name: 'sync',
        run: async () => {
          if (fails) throw away;
        },
      },
      () => {
        failures += 1;
      },
    );
  await sync();
  locked = true;
  await sync();
  locked = false;
  stopped = true;
  await sync();
  stopped = false;
  assert.equal(failures, 1);
  now = 3 * minute;
  await sync();
  assert.deepEqual(found, ['sync']);
  fails = false;
  await sync();
  fails = true;
  await sync();
  assert.deepEqual(found, ['sync']);
  assert.equal(failures, 3);
});

await test('a failure that throws when it is read is reported at once', (t) => {
  const found = reports(t);
  const failure = Object.defineProperty(new Error('x'), 'code', {
    get: () => {
      throw new Error('person@example.com');
    },
  });
  createJobFaults().failed('sync', failure);
  createReminderFaults(createLogger({ write: () => undefined }))(
    'sender',
    new WorkspaceErasureFailedError(failure),
  );
  assert.deepEqual(found, ['sync', 'sender']);
});
