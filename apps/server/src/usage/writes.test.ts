import assert from 'node:assert/strict';
import test from 'node:test';
import { OperationalError } from '@tidynotebook/core';
import {
  closeWithLastWrite,
  startUsageWrites,
  usageFailureEvent,
} from './writes.ts';

await test('the last write runs after the close and before the store closes', async () => {
  const steps: string[] = [];
  await closeWithLastWrite(
    () => {
      steps.push('close');
      return Promise.resolve();
    },
    {
      stop: () => {
        steps.push('write');
        return Promise.resolve();
      },
    },
    () => {
      steps.push('after');
      return Promise.resolve();
    },
  );
  assert.deepEqual(steps, ['close', 'write', 'after']);
});

await test('a close step that fails still writes the last sums', async () => {
  // Review of PR 290. A failed close step skipped the last write, so the
  // counts of the last interval of the process were lost.
  const steps: string[] = [];
  await assert.rejects(
    closeWithLastWrite(
      () => Promise.reject(new Error('the pool did not end')),
      {
        stop: () => {
          steps.push('write');
          return Promise.resolve();
        },
      },
      () => {
        steps.push('after');
        return Promise.resolve();
      },
    ),
    /the pool did not end/,
  );
  assert.deepEqual(steps, ['write', 'after']);
});

await test('a write that stops at a lock wait is a retry, and other failures stay faults', () => {
  const lockTimeout = Object.assign(new Error('lock timeout'), {
    code: '55P03',
  });
  assert.equal(usageFailureEvent(lockTimeout, false), 'maintenance.retry');
  assert.equal(
    usageFailureEvent(
      new OperationalError('timeout', 'wrapped', { cause: lockTimeout }),
      false,
    ),
    'maintenance.retry',
  );
  const statementTimeout = Object.assign(new Error('statement timeout'), {
    code: '57014',
  });
  assert.equal(
    usageFailureEvent(statementTimeout, false),
    'maintenance.failed',
  );
  assert.equal(
    usageFailureEvent(new Error('down'), false),
    'maintenance.failed',
  );
  // Review of PR 993. The last write of a stopping process has no next
  // write, so its sums are lost and its lock wait is a fault.
  assert.equal(usageFailureEvent(lockTimeout, true), 'maintenance.failed');
});

await test('only the write at the stop is the last write', async () => {
  const calls: boolean[] = [];
  const writes = startUsageWrites(
    { flush: () => Promise.reject(new Error('down')) },
    5,
    (_error, last) => calls.push(last),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  await writes.stop();
  assert.ok(calls.length >= 2);
  assert.deepEqual(calls.slice(0, -1).filter(Boolean), []);
  assert.equal(calls.at(-1), true);
});
