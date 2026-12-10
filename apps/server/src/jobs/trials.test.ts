import assert from 'node:assert/strict';
import test from 'node:test';
import type { Analytics } from '../analytics/recorder.ts';
import { createTrialExpiry } from './trials.ts';

const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';

await test('the sweep reports one expired trial end for each account it ended', async () => {
  const recorded: Parameters<Analytics['record']>[] = [];
  const answers: (readonly string[])[] = [[first, second], []];
  const run = createTrialExpiry(
    { expireTrialAccounts: () => Promise.resolve(answers.shift() ?? []) },
    { record: (...call) => recorded.push(call) },
  );
  await run();
  await run();
  assert.deepEqual(recorded, [
    [
      { accountId: first },
      {
        name: 'trial.ended',
        properties: { converted: false, cause: 'expired' },
      },
      'trial.ended',
    ],
    [
      { accountId: second },
      {
        name: 'trial.ended',
        properties: { converted: false, cause: 'expired' },
      },
      'trial.ended',
    ],
  ]);
});

await test('a failed sweep reports nothing and fails the job', async () => {
  const recorded: unknown[] = [];
  const run = createTrialExpiry(
    { expireTrialAccounts: () => Promise.reject(new Error('down')) },
    { record: (...call) => recorded.push(call) },
  );
  await assert.rejects(run(), /down/);
  assert.deepEqual(recorded, []);
});
