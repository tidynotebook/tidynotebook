import assert from 'node:assert/strict';
import test from 'node:test';
import { OperationalError } from '@notesapp/core';
import { closeWithLastWrite, usageFailureEvent } from './writes.ts';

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
  assert.equal(usageFailureEvent(lockTimeout), 'maintenance.retry');
  assert.equal(
    usageFailureEvent(
      new OperationalError('timeout', 'wrapped', { cause: lockTimeout }),
    ),
    'maintenance.retry',
  );
  const statementTimeout = Object.assign(new Error('statement timeout'), {
    code: '57014',
  });
  assert.equal(usageFailureEvent(statementTimeout), 'maintenance.failed');
  assert.equal(usageFailureEvent(new Error('down')), 'maintenance.failed');
});
