import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { OperationalError } from '@tidynotebook/core';
import { setTelemetry, telemetry } from '../telemetry.ts';
import { createJobFaults, createReminderFaults } from './job-faults.ts';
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
  faults.failed('workspace-erasure', new WorkspaceErasureFailedError(true));
  now = 2 * minute;
  faults.succeeded('oauth-repeats');
  now = 3 * minute;
  faults.failed('oauth-repeats', away);
  assert.deepEqual(found, []);
  faults.failed('workspace-erasure', new WorkspaceErasureFailedError(true));
  assert.deepEqual(found, ['workspace-erasure']);
  faults.failed('sync', new Error('broken'));
  assert.deepEqual(found, ['workspace-erasure', 'sync']);
});

for (const job of ['schedules', 'planner', 'sender'] as const)
  await test(`the ${job} job that never recovers is always reported`, (t) => {
    const found = reports(t);
    let now = 0;
    const failed = createReminderFaults(() => now);
    for (; now < 3 * minute; now += 15_000) failed(job, away);
    assert.deepEqual(found, []);
    failed(job, away);
    assert.deepEqual(found, [job]);
    now += 120 * minute;
    failed(job, new Error('broken'));
    assert.deepEqual(found, [job, job]);
  });
